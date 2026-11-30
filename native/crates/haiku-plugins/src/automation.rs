//! Plugin background tasks (`definePlugin({ tasks })`): switches, runs and their record.
//!
//! The host owns whether a task is on (`plugins/automation/<sourceId>.json`), never the
//! plugin's own storage, so a plugin cannot turn its tasks on by itself. Runs go through
//! `Source::invoke_timeout`, so credential refresh and replay apply; the task's timeout is
//! enforced by cancelling (the JS sees `ctx.signal`) before the VM's own fatal deadline.
//!
//! Implemented triggers: `startup` (once per launch) and manual runs. `every`/`daily`
//! are validated and shown, not yet scheduled.
use crate::{Cancellation, Host, PluginError, Result, TaskInfo, host::valid_path};
use haiku_store::json_file;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    collections::{BTreeMap, BTreeSet},
    path::PathBuf,
    sync::{
        Arc, Mutex, Weak,
        atomic::{AtomicBool, Ordering},
    },
    time::{Duration, SystemTime, UNIX_EPOCH},
};

/// Kept per task: the user's switch and the last run.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskState {
    /// None: the task's declared default.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub enabled: Option<bool>,
    /// Unix milliseconds.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_run: Option<u64>,
    /// "succeeded" | "failed" | "skipped" | "cancelled".
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_status: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_message: Option<String>,
    /// "startup" | "manual".
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_trigger: Option<String>,
    #[serde(default)]
    pub failures: u32,
}
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
struct SourceState {
    #[serde(default)]
    tasks: BTreeMap<String, TaskState>,
}
/// What one run came to, as shown to the user.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RunOutcome {
    pub status: String,
    /// The plugin's message; None when it returned nothing (nothing to do).
    pub message: Option<String>,
    pub detail: Option<String>,
}

/// Consecutive failures after which a task turns itself off.
const PAUSE_AFTER: u32 = 3;

pub struct Automation {
    host: Weak<Host>,
    dir: PathBuf,
    lock: Mutex<()>,
    running: Mutex<BTreeSet<(String, String)>>,
    started: AtomicBool,
}
fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}
fn text(value: &Value, key: &str) -> Option<String> {
    value[key]
        .as_str()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_owned)
}
impl Automation {
    pub(crate) fn new(host: &Arc<Host>) -> Arc<Self> {
        Arc::new(Self {
            host: Arc::downgrade(host),
            dir: host.root.join("automation"),
            lock: Mutex::new(()),
            running: Mutex::default(),
            started: AtomicBool::new(false),
        })
    }
    fn host(&self) -> Result<Arc<Host>> {
        self.host
            .upgrade()
            .ok_or_else(|| PluginError::new("PLUGIN_UNAVAILABLE", "Plugin host closed"))
    }
    fn path(&self, source: &str) -> Result<PathBuf> {
        valid_path(source)?;
        Ok(self.dir.join(format!("{source}.json")))
    }
    fn read(&self, source: &str) -> Result<SourceState> {
        Ok(json_file::read(&self.path(source)?)?.unwrap_or_default())
    }
    fn update<T>(&self, source: &str, f: impl FnOnce(&mut SourceState) -> T) -> Result<T> {
        let _guard = self.lock.lock().unwrap();
        let mut state = self.read(source)?;
        let value = f(&mut state);
        std::fs::create_dir_all(&self.dir)?;
        json_file::write(&self.path(source)?, &state)?;
        Ok(value)
    }
    fn declared(&self, source: &str) -> Result<(String, String, Vec<TaskInfo>)> {
        let host = self.host()?;
        let record = host
            .records()
            .into_iter()
            .find(|r| r.source_id == source)
            .ok_or_else(|| PluginError::new("NOT_FOUND", "Source not found"))?;
        let descriptor = host.package(&record.plugin_id)?.descriptor;
        Ok((record.plugin_id, descriptor.name, descriptor.tasks))
    }
    /// The declared tasks of a source with their switch, last run and whether one runs now.
    pub fn tasks(&self, source: &str) -> Result<Value> {
        let (_, _, tasks) = self.declared(source)?;
        let state = self.read(source)?;
        let running = self.running.lock().unwrap().clone();
        Ok(Value::Array(
            tasks
                .into_iter()
                .map(|task| {
                    let s = state.tasks.get(&task.id).cloned().unwrap_or_default();
                    json!({
                        "id": task.id, "title": task.title, "description": task.description,
                        "scheduleText": task.schedule_text, "requires": task.requires,
                        "startup": task.schedule.startup,
                        "enabled": s.enabled.unwrap_or(task.default_enabled),
                        "running": running.contains(&(source.to_string(), task.id.clone())),
                        "lastRun": s.last_run, "lastStatus": s.last_status,
                        "lastMessage": s.last_message, "lastTrigger": s.last_trigger,
                        "failures": s.failures,
                    })
                })
                .collect(),
        ))
    }
    /// Turn a task on or off; turning it on clears its failure count.
    pub fn set_enabled(&self, source: &str, task: &str, enabled: bool) -> Result<()> {
        let (_, _, tasks) = self.declared(source)?;
        if !tasks.iter().any(|t| t.id == task) {
            return Err(PluginError::new("NOT_FOUND", "Task not found"));
        }
        self.update(source, |state| {
            let entry = state.tasks.entry(task.into()).or_default();
            entry.enabled = Some(enabled);
            if enabled {
                entry.failures = 0;
            }
        })
    }
    fn emit(&self, event: Value) {
        if let Ok(host) = self.host() {
            let _ = crate::events::sender(&host.root).send(event);
        }
    }
    /// Run one task now. `trigger` is "startup" or "manual" (passed to the plugin as
    /// `ctx.trigger`). A task already running is rejected; a source needing login is skipped.
    pub async fn run(&self, source: &str, task_id: &str, trigger: &str) -> Result<RunOutcome> {
        let (plugin, plugin_name, tasks) = self.declared(source)?;
        let task = tasks
            .into_iter()
            .find(|t| t.id == task_id)
            .ok_or_else(|| PluginError::new("NOT_FOUND", "Task not found"))?;
        let key = (source.to_string(), task.id.clone());
        if !self.running.lock().unwrap().insert(key.clone()) {
            return Err(PluginError::new("TASK_RUNNING", "任务正在运行"));
        }
        struct Release<'a>(&'a Mutex<BTreeSet<(String, String)>>, (String, String));
        impl Drop for Release<'_> {
            fn drop(&mut self) {
                self.0.lock().unwrap().remove(&self.1);
            }
        }
        let _release = Release(&self.running, key);
        let base = json!({"kind":"automation","sourceId":source,"pluginId":plugin,
            "pluginName":plugin_name,"taskId":task.id,"title":task.title,
            "trigger":trigger,"notify":task.notify});
        let mut started = base.clone();
        started["status"] = json!("started");
        self.emit(started);
        let last_run = self.read(source)?.tasks.get(&task.id).and_then(|s| s.last_run);
        let result = self.invoke(source, &task, trigger, last_run).await;
        let outcome = match &result {
            Ok(outcome) => outcome.clone(),
            Err(error) => RunOutcome {
                status: if error.code == "CANCELLED" { "cancelled" } else { "failed" }.into(),
                message: Some(error.message.clone()),
                detail: Some(error.code.clone()),
            },
        };
        let paused = self.update(source, |state| {
            let entry = state.tasks.entry(task.id.clone()).or_default();
            entry.last_run = Some(now_ms());
            entry.last_status = Some(outcome.status.clone());
            entry.last_message = outcome.message.clone();
            entry.last_trigger = Some(trigger.into());
            match outcome.status.as_str() {
                "succeeded" => entry.failures = 0,
                // Only scheduled runs count toward the automatic pause.
                "failed" if trigger != "manual" => {
                    entry.failures += 1;
                    if entry.failures >= PAUSE_AFTER && entry.enabled.unwrap_or(task.default_enabled) {
                        entry.enabled = Some(false);
                        return true;
                    }
                }
                _ => {}
            }
            false
        })?;
        let mut event = base;
        event["status"] = json!(outcome.status);
        event["message"] = json!(outcome.message);
        event["detail"] = json!(outcome.detail);
        event["paused"] = json!(paused);
        self.emit(event);
        result
    }
    async fn invoke(
        &self,
        source_id: &str,
        task: &TaskInfo,
        trigger: &str,
        last_run: Option<u64>,
    ) -> Result<RunOutcome> {
        let host = self.host()?;
        if !host.package_enabled(&self.declared(source_id)?.0) {
            return Err(PluginError::new("PLUGIN_UNAVAILABLE", "插件已停用"));
        }
        let source = host
            .source(source_id)
            .map_err(|_| PluginError::new("PLUGIN_UNAVAILABLE", "来源已禁用"))?;
        if task.requires == "signedIn" && source.needs_login() {
            return Ok(RunOutcome {
                status: "skipped".into(),
                message: Some("需要重新登录".into()),
                detail: Some("AUTH_REQUIRED".into()),
            });
        }
        let soft = Duration::from_secs(task.timeout);
        let cancel = Cancellation::default();
        let call = source.invoke_timeout(
            "task.run",
            vec![json!(task.id)],
            json!({"trigger": trigger, "lastRun": last_run}),
            Some(&cancel),
            soft + Duration::from_secs(5),
        );
        tokio::pin!(call);
        let value = tokio::select! {
            result = &mut call => result?,
            _ = tokio::time::sleep(soft) => {
                cancel.cancel();
                let _ = call.await;
                return Err(PluginError::new("TIMEOUT", format!("任务超过 {} 秒未完成", task.timeout)));
            }
        };
        let (message, detail, refresh) = match &value {
            Value::String(s) => (Some(s.trim().to_string()).filter(|s| !s.is_empty()), None, vec![]),
            Value::Object(_) => (
                text(&value, "message"),
                text(&value, "detail"),
                value["refresh"]
                    .as_array()
                    .map(|a| a.iter().filter_map(|v| v.as_str().map(str::to_owned)).collect())
                    .unwrap_or_default(),
            ),
            _ => (None, None, vec![]),
        };
        if refresh.iter().any(|r| r == "user")
            && source.descriptor().capabilities.iter().any(|c| c == "auth.user")
        {
            // The run succeeded; a stale account label is not worth failing it over.
            match source.invoke("auth.user", vec![], json!({}), None).await {
                Ok(user) if !user.is_null() => {
                    let _ = source.set_user(Some(user));
                }
                Ok(_) => {}
                Err(error) => log::warn!("Refreshing user after task failed: {}", error.code),
            }
        }
        Ok(RunOutcome {
            status: "succeeded".into(),
            message,
            detail,
        })
    }
    /// Run every enabled `startup` task once for this process. Sources run one after
    /// another (a source's calls queue on its VM anyway). Later calls do nothing.
    pub async fn run_startup(&self) {
        if self.started.swap(true, Ordering::SeqCst) {
            return;
        }
        let Ok(host) = self.host() else { return };
        for record in host.records().into_iter().filter(|r| r.enabled) {
            let Ok(package) = host.package(&record.plugin_id) else { continue };
            if !host.package_enabled(&record.plugin_id) {
                continue;
            }
            let state = self.read(&record.source_id).unwrap_or_default();
            for task in package.descriptor.tasks.iter().filter(|t| t.schedule.startup) {
                let enabled = state
                    .tasks
                    .get(&task.id)
                    .and_then(|s| s.enabled)
                    .unwrap_or(task.default_enabled);
                if !enabled {
                    continue;
                }
                if let Err(error) = self.run(&record.source_id, &task.id, "startup").await {
                    log::warn!(
                        "Startup task {}:{} failed: {}",
                        record.source_id,
                        task.id,
                        error.code
                    );
                }
            }
        }
    }
    /// Forget a removed source's tasks.
    pub fn forget(&self, source: &str) {
        if let Ok(path) = self.path(source) {
            let _ = std::fs::remove_file(path);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::describe_schedule;

    const PLUGIN: &str = r#"
import { definePlugin } from "haiku";
export default definePlugin({
  id: "test.tasks", name: "任务测试", version: "1.0.0",
  search: { async track() { return { items: [] }; } },
  tasks: [
    { id: "claim", title: "领取", description: "启动时领取一次", schedule: { startup: true }, defaultEnabled: true,
      async run(ctx) {
        if (ctx.storage.get("claimed")) return;
        ctx.storage.set("claimed", true);
        return { message: "已领取 " + ctx.trigger };
      } },
    { id: "off", title: "默认关闭", description: "不应运行", schedule: { startup: true, daily: "08:30", days: [3, 1] },
      async run() { throw new Error("should not run"); } },
    { id: "slow", title: "超时", description: "超时被取消", schedule: { every: "6h" }, timeout: 1,
      async run(ctx) {
        await new Promise((resolve, reject) => {
          const timer = setTimeout(resolve, 20000);
          ctx.signal.addEventListener("abort", () => { clearTimeout(timer); reject(new Error("aborted")); });
        });
      } },
  ],
});
"#;
    async fn install(host: &Arc<Host>, code: &str) -> Result<crate::Descriptor> {
        host.install_files(BTreeMap::from([("plugin.ts".into(), code.as_bytes().to_vec())]), false)
            .await
    }
    fn task<'a>(tasks: &'a Value, id: &str) -> &'a Value {
        tasks.as_array().unwrap().iter().find(|t| t["id"] == id).unwrap()
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn startup_runs_enabled_tasks_once_and_records_outcomes() {
        let dir = tempfile::tempdir().unwrap();
        let host = Host::open(dir.path()).await.unwrap();
        let descriptor = install(&host, PLUGIN).await.unwrap();
        assert_eq!(descriptor.tasks.len(), 3);
        assert_eq!(descriptor.tasks[1].schedule.days, Some(vec![1, 3]));
        assert_eq!(descriptor.tasks[1].schedule_text, "每次启动时；每周一、三 08:30");
        assert_eq!(descriptor.tasks[1].requires, "always");
        let source = host.activate("test.tasks").await.unwrap();
        let id = source.record.source_id.clone();
        let automation = host.automation();
        let mut events = host.subscribe_events();

        automation.run_startup().await;
        let tasks = automation.tasks(&id).unwrap();
        assert_eq!(task(&tasks, "claim")["lastStatus"], "succeeded");
        assert_eq!(task(&tasks, "claim")["lastMessage"], "已领取 startup");
        assert_eq!(task(&tasks, "off")["enabled"], false);
        assert!(task(&tasks, "off")["lastRun"].is_null());
        let mut finished = vec![];
        while let Ok(event) = events.try_recv() {
            if event["kind"] == "automation" && event["status"] != "started" {
                finished.push(event);
            }
        }
        assert_eq!(finished.len(), 1);
        assert_eq!(finished[0]["message"], "已领取 startup");

        // Once per process; a manual run finds nothing left to claim and says nothing.
        automation.run_startup().await;
        let outcome = automation.run(&id, "claim", "manual").await.unwrap();
        assert_eq!(outcome.status, "succeeded");
        assert_eq!(outcome.message, None);

        automation.set_enabled(&id, "claim", false).unwrap();
        assert_eq!(task(&automation.tasks(&id).unwrap(), "claim")["enabled"], false);
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_task_past_its_timeout_is_cancelled_and_the_source_still_works() {
        let dir = tempfile::tempdir().unwrap();
        let host = Host::open(dir.path()).await.unwrap();
        install(&host, PLUGIN).await.unwrap();
        let id = host.activate("test.tasks").await.unwrap().record.source_id.clone();
        let automation = host.automation();
        let started = std::time::Instant::now();
        let error = automation.run(&id, "slow", "manual").await.unwrap_err();
        assert_eq!(error.code, "TIMEOUT");
        assert!(started.elapsed() < Duration::from_secs(5));
        let outcome = automation.run(&id, "claim", "manual").await.unwrap();
        assert_eq!(outcome.message.as_deref(), Some("已领取 manual"));
        assert_eq!(task(&automation.tasks(&id).unwrap(), "slow")["lastStatus"], "failed");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn invalid_task_declarations_fail_install() {
        let dir = tempfile::tempdir().unwrap();
        let host = Host::open(dir.path()).await.unwrap();
        for (bad, expected) in [
            (r#"{ id: "a", title: "t", description: "d", schedule: { every: 5 }, async run() {} }"#, "at least 15"),
            (r#"{ id: "A", title: "t", description: "d", schedule: { startup: true }, async run() {} }"#, "invalid id"),
            (r#"{ id: "a", title: "t", description: "d", schedule: {}, async run() {} }"#, "needs startup"),
            (r#"{ id: "a", title: "t", schedule: { startup: true }, async run() {} }"#, "missing description"),
            (r#"{ id: "a", title: "t", description: "d", schedule: { daily: "8:30" }, async run() {} }"#, "HH:MM"),
        ] {
            let code = format!(
                r#"import {{ definePlugin }} from "haiku";
export default definePlugin({{ id: "test.bad", name: "坏", version: "1.0.0",
  search: {{ async track() {{ return {{ items: [] }}; }} }}, tasks: [{bad}] }});"#
            );
            let error = install(&host, &code).await.unwrap_err();
            assert!(error.message.contains(expected), "{bad}: {}", error.message);
        }
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn descriptors_cached_by_an_older_host_are_described_again() {
        let dir = tempfile::tempdir().unwrap();
        {
            let host = Host::open(dir.path()).await.unwrap();
            install(&host, PLUGIN).await.unwrap();
            let path = host.package("test.tasks").unwrap().path.join("descriptor.json");
            let mut old: Value = serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
            old.as_object_mut().unwrap().remove("tasks");
            old.as_object_mut().unwrap().remove("format");
            std::fs::write(&path, serde_json::to_vec(&old).unwrap()).unwrap();
            assert!(host.package("test.tasks").unwrap().descriptor.tasks.is_empty());
        }
        let host = Host::open(dir.path()).await.unwrap();
        let descriptor = host.package("test.tasks").unwrap().descriptor;
        assert_eq!(descriptor.tasks.len(), 3);
        assert_eq!(descriptor.format, crate::DESCRIPTOR_FORMAT);
    }

    #[test]
    fn schedules_read_naturally() {
        let s = |schedule: Schedule| describe_schedule(&schedule);
        assert_eq!(s(Schedule { startup: true, ..Default::default() }), "每次启动时");
        assert_eq!(s(Schedule { every: Some(360), jitter: Some(30), ..Default::default() }), "每 6 小时（随机延后至多 30 分钟）");
        assert_eq!(s(Schedule { every: Some(45), ..Default::default() }), "每 45 分钟");
        assert_eq!(s(Schedule { daily: Some("08:30".into()), ..Default::default() }), "每天 08:30");
    }
    use crate::Schedule;
}
