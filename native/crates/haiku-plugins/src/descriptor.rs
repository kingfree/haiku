use crate::{PluginError, Result, sdk};
use haiku_jsrt::{Runtime, RuntimeOptions};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{collections::BTreeMap, path::Path};

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Covers {
    pub sizes: Vec<u32>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Descriptor {
    pub id: String,
    pub name: String,
    pub version: String,
    pub author: Option<String>,
    pub logo: Option<String>,
    pub description: Option<String>,
    pub kind: String,
    pub scraper: bool,
    pub capabilities: Vec<String>,
    pub auth_methods: Vec<String>,
    #[serde(default)]
    pub auth: Option<Value>,
    pub connection: Option<Value>,
    pub http: Option<Value>,
    #[serde(default)]
    pub covers: Option<Covers>,
    pub library_cards: Vec<Value>,
    #[serde(default)]
    pub builtin: bool,
    /// Background tasks the plugin declares (`tasks`), without their handlers.
    #[serde(default)]
    pub tasks: Vec<TaskInfo>,
    /// Descriptor layout revision; older cached descriptors are regenerated on open.
    #[serde(default)]
    pub format: u32,
}
/// The descriptor layout this host writes. Bump when describe_package reads new fields.
pub const DESCRIPTOR_FORMAT: u32 = 1;

/// When a task runs. At least one trigger is set.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Schedule {
    /// Fixed interval in minutes (at least 15).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub every: Option<u64>,
    /// Local time of day, "HH:MM".
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub daily: Option<String>,
    /// Weekdays for `daily`, 0 = Sunday.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub days: Option<Vec<u8>>,
    /// Random delay of up to this many minutes.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub jitter: Option<u64>,
    /// Run once after each application launch.
    #[serde(default)]
    pub startup: bool,
}
/// A declared background task (`definePlugin({ tasks })`) without its handler.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskInfo {
    pub id: String,
    pub title: String,
    pub description: String,
    pub schedule: Schedule,
    /// Human-readable schedule shared by every surface that shows it.
    pub schedule_text: String,
    /// "signedIn" or "always".
    pub requires: String,
    /// "auto" or "never".
    pub notify: String,
    pub default_enabled: bool,
    /// Seconds.
    pub timeout: u64,
}
fn invalid(message: impl Into<String>) -> PluginError {
    PluginError::new("INVALID_PLUGIN", message)
}
fn parse_every(value: &Value) -> Result<u64> {
    let minutes = match value {
        Value::Number(n) => n.as_u64().ok_or_else(|| invalid("tasks: every must be a positive number of minutes"))?,
        Value::String(text) => {
            let text = text.trim();
            let (digits, unit) = text.split_at(text.find(|c: char| !c.is_ascii_digit()).unwrap_or(text.len()));
            let n: u64 = digits.parse().map_err(|_| invalid(format!("tasks: invalid every {text:?}")))?;
            match unit.trim() {
                "" | "m" | "min" => n,
                "h" => n
                    .checked_mul(60)
                    .ok_or_else(|| invalid(format!("tasks: every overflow {text:?}")))?,
                "d" => n
                    .checked_mul(60 * 24)
                    .ok_or_else(|| invalid(format!("tasks: every overflow {text:?}")))?,
                _ => return Err(invalid(format!("tasks: invalid every {text:?}"))),
            }
        }
        _ => return Err(invalid("tasks: every must be minutes or a string like \"6h\"")),
    };
    if minutes < 15 {
        return Err(invalid("tasks: every must be at least 15 minutes"));
    }
    Ok(minutes)
}
fn parse_time(text: &str) -> Option<(u32, u32)> {
    let (h, m) = text.trim().split_once(':')?;
    let (h, m) = (h.parse().ok()?, m.parse().ok()?);
    (h < 24 && m < 60 && text.trim().len() == 5).then_some((h, m))
}
/// "每次启动时", "每 6 小时", "每天 08:30（随机延后至多 30 分钟）"…
pub fn describe_schedule(schedule: &Schedule) -> String {
    let mut parts = Vec::new();
    if schedule.startup {
        parts.push("每次启动时".to_string());
    }
    if let Some(minutes) = schedule.every {
        parts.push(if minutes % (60 * 24) == 0 {
            format!("每 {} 天", minutes / (60 * 24))
        } else if minutes % 60 == 0 {
            format!("每 {} 小时", minutes / 60)
        } else {
            format!("每 {minutes} 分钟")
        });
    }
    if let Some(time) = &schedule.daily {
        const NAMES: [&str; 7] = ["日", "一", "二", "三", "四", "五", "六"];
        match &schedule.days {
            Some(days) if days.len() < 7 => {
                let names = days
                    .iter()
                    .filter_map(|&d| NAMES.get(d as usize).copied())
                    .collect::<Vec<_>>()
                    .join("、");
                parts.push(format!("每周{names} {time}"));
            }
            _ => parts.push(format!("每天 {time}")),
        }
    }
    let mut text = parts.join("；");
    if let Some(jitter) = schedule.jitter.filter(|j| *j > 0) {
        if schedule.every.is_some() || schedule.daily.is_some() {
            text.push_str(&format!("（随机延后至多 {jitter} 分钟）"));
        }
    }
    text
}
fn parse_tasks(value: &Value, has_auth: bool) -> Result<Vec<TaskInfo>> {
    if value.is_null() {
        return Ok(vec![]);
    }
    let list = value.as_array().ok_or_else(|| invalid("tasks must be an array"))?;
    if list.len() > 8 {
        return Err(invalid("tasks: at most 8 tasks"));
    }
    let mut out: Vec<TaskInfo> = Vec::new();
    for task in list {
        let text = |key: &str| task[key].as_str().map(str::trim).filter(|s| !s.is_empty()).map(str::to_owned);
        let id = text("id").ok_or_else(|| invalid("tasks: missing id"))?;
        if id.len() > 40 || !id.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-') {
            return Err(invalid(format!("tasks: invalid id {id:?} (use [a-z0-9-])")));
        }
        if out.iter().any(|t| t.id == id) {
            return Err(invalid(format!("tasks: duplicate id {id:?}")));
        }
        let title = text("title").ok_or_else(|| invalid(format!("tasks.{id}: missing title")))?;
        if title.chars().count() > 40 {
            return Err(invalid(format!("tasks.{id}: title is longer than 40 characters")));
        }
        let description = text("description").ok_or_else(|| invalid(format!("tasks.{id}: missing description")))?;
        if task["run"] != "function" {
            return Err(invalid(format!("tasks.{id}: run must be a function")));
        }
        let raw = &task["schedule"];
        if !raw.is_object() {
            return Err(invalid(format!("tasks.{id}: missing schedule")));
        }
        let mut schedule = Schedule {
            every: (!raw["every"].is_null()).then(|| parse_every(&raw["every"])).transpose()?,
            daily: None,
            days: None,
            jitter: raw["jitter"].as_u64(),
            startup: raw["startup"].as_bool().unwrap_or(false),
        };
        if let Some(time) = raw["daily"].as_str() {
            parse_time(time).ok_or_else(|| invalid(format!("tasks.{id}: daily must be \"HH:MM\"")))?;
            schedule.daily = Some(time.trim().into());
        }
        if let Some(days) = raw["days"].as_array() {
            let mut parsed = days.iter().map(|d| d.as_u64().filter(|d| *d < 7).map(|d| d as u8))
                .collect::<Option<Vec<_>>>().ok_or_else(|| invalid(format!("tasks.{id}: days must be 0-6")))?;
            parsed.sort_unstable();
            parsed.dedup();
            if parsed.is_empty() {
                return Err(invalid(format!("tasks.{id}: days must not be empty")));
            }
            schedule.days = Some(parsed);
        }
        if schedule.jitter.is_some_and(|j| j > 60) {
            return Err(invalid(format!("tasks.{id}: jitter must be at most 60 minutes")));
        }
        if !schedule.startup && schedule.every.is_none() && schedule.daily.is_none() {
            return Err(invalid(format!("tasks.{id}: schedule needs startup, every or daily")));
        }
        let requires = text("requires").unwrap_or_else(|| if has_auth { "signedIn" } else { "always" }.into());
        if requires != "signedIn" && requires != "always" {
            return Err(invalid(format!("tasks.{id}: requires must be \"signedIn\" or \"always\"")));
        }
        let notify = text("notify").unwrap_or_else(|| "auto".into());
        if notify != "auto" && notify != "never" {
            return Err(invalid(format!("tasks.{id}: notify must be \"auto\" or \"never\"")));
        }
        let timeout = task["timeout"].as_u64().unwrap_or(30);
        if !(1..=60).contains(&timeout) {
            return Err(invalid(format!("tasks.{id}: timeout must be 1-60 seconds")));
        }
        out.push(TaskInfo {
            schedule_text: describe_schedule(&schedule),
            id,
            title,
            description,
            schedule,
            requires,
            notify,
            default_enabled: task["defaultEnabled"].as_bool().unwrap_or(false),
            timeout,
        });
    }
    Ok(out)
}
pub(crate) fn options(
    id: &str,
    storage: Option<std::path::PathBuf>,
    describe: bool,
) -> RuntimeOptions {
    RuntimeOptions {
        instance_id: id.into(),
        storage_path: storage,
        describe_only: describe,
        modules: BTreeMap::from([("haiku".into(), sdk::MODULE.into())]),
        log: Some(std::sync::Arc::new(
            |record| log::debug!(target:"haiku_plugins","{} {} {}",record.instance_id,record.level,record.message),
        )),
        ..Default::default()
    }
}
pub async fn describe_package(root: &Path) -> Result<Descriptor> {
    let vm = Runtime::with_options(options("descriptor", None, true))?;
    vm.load_package(root, "plugin.ts").await?;
    let shape = vm.describe().await?;
    let def = &shape["default"];
    let required = |key: &str| -> Result<String> {
        def[key]
            .as_str()
            .filter(|s| !s.is_empty())
            .map(str::to_owned)
            .ok_or_else(|| PluginError::new("INVALID_PLUGIN", format!("Missing {key}")))
    };
    let id = required("id")?;
    if id == "."
        || id == ".."
        || !id
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'.' || b == b'-')
    {
        return Err(PluginError::new("INVALID_PLUGIN", "Invalid plugin id"));
    }
    let version = required("version")?;
    semver::Version::parse(&version)
        .map_err(|e| PluginError::new("INVALID_PLUGIN", e.to_string()))?;
    let mut capabilities = Vec::new();
    fn functions(value: &Value, path: &str, out: &mut Vec<String>) {
        if value == "function" {
            out.push(path.into());
        } else if let Some(object) = value.as_object() {
            for (k, v) in object {
                functions(v, &format!("{path}.{k}"), out);
            }
        }
    }
    for key in [
        "search",
        "track",
        "album",
        "artist",
        "playlist",
        "toplist",
        "program",
        "radio",
        "home",
        "categories",
        "me",
        "library",
        "scrape",
        "auth",
    ] {
        if !def[key].is_null() {
            functions(&def[key], key, &mut capabilities);
        }
    }
    let scraper = !def["scrape"].is_null();
    let content = capabilities.iter().any(|c| !c.starts_with("scrape."));
    let kind = if !def["connection"].is_null() {
        "library"
    } else if content {
        "provider"
    } else if scraper {
        "scraper"
    } else {
        return Err(PluginError::new(
            "INVALID_PLUGIN",
            "Plugin has no capabilities",
        ));
    };
    let mut connection = def.get("connection").cloned();
    if let Some(value) = &mut connection {
        if let Some(o) = value.as_object_mut() {
            o.remove("verify");
        }
    }
    let auth_methods = ["qrcode", "sms", "password", "cookie", "web"]
        .into_iter()
        .filter(|k| !def["auth"][k].is_null())
        .map(str::to_owned)
        .collect();
    let covers: Option<Covers> = def
        .get("covers")
        .cloned()
        .map(serde_json::from_value)
        .transpose()?;
    if covers.as_ref().is_some_and(|c| {
        c.sizes.is_empty() || c.sizes[0] == 0 || c.sizes.windows(2).any(|w| w[0] >= w[1])
    }) {
        return Err(PluginError::new(
            "INVALID_PLUGIN",
            "covers.sizes must be positive, nonempty and strictly ascending",
        ));
    }
    let tasks = parse_tasks(&def["tasks"], !def["auth"].is_null())?;
    let descriptor = Descriptor {
        tasks,
        format: DESCRIPTOR_FORMAT,
        id,
        name: required("name")?,
        version,
        author: def["author"].as_str().map(str::to_owned),
        logo: def["logo"].as_str().map(str::to_owned),
        description: def["description"].as_str().map(str::to_owned),
        kind: kind.into(),
        scraper,
        capabilities,
        auth_methods,
        auth: def.get("auth").cloned().map(|mut auth| {
            fn strip_functions(value: &mut Value) {
                if let Some(object) = value.as_object_mut() {
                    object.retain(|_, value| value != "function");
                    for child in object.values_mut() {
                        strip_functions(child);
                    }
                }
            }
            strip_functions(&mut auth);
            auth
        }),
        connection,
        http: def.get("http").cloned(),
        covers,
        library_cards: def["library"]["cards"]
            .as_array()
            .cloned()
            .unwrap_or_default(),
        builtin: false,
    };
    Ok(descriptor)
}
pub fn normalize_source_url(raw: &str) -> String {
    let mut text = raw.trim().to_owned();
    if text.is_empty() {
        return text;
    }
    if !text.to_ascii_lowercase().starts_with("http://")
        && !text.to_ascii_lowercase().starts_with("https://")
    {
        text = format!("http://{text}");
    }
    text = text.trim_end_matches('/').to_owned();
    let lower = text.to_ascii_lowercase();
    if lower.ends_with("/rest") {
        text.truncate(text.len() - 5);
    } else if lower.ends_with("/app") {
        text.truncate(text.len() - 4);
    }
    url::Url::parse(&text)
        .map(|u| u.to_string().trim_end_matches('/').into())
        .unwrap_or(text)
}
pub fn source_id(descriptor: &Descriptor, values: &BTreeMap<String, String>) -> String {
    use sha1::{Digest, Sha1};
    if descriptor.kind != "library" {
        return descriptor.id.clone();
    }
    let connection = descriptor.connection.as_ref().unwrap();
    let keys = connection["identity"]
        .as_array()
        .map(|a| a.iter().collect::<Vec<_>>())
        .unwrap_or_default();
    let identity = keys
        .iter()
        .filter_map(|key| key.as_str())
        .map(|key| {
            let value = values.get(key).map(String::as_str).unwrap_or("");
            if connection["fields"][key]["type"] == "url" {
                normalize_source_url(value)
            } else {
                value.trim().into()
            }
        })
        .collect::<Vec<_>>()
        .join("|");
    {
        let hash = Sha1::digest(identity.as_bytes())
            .iter()
            .take(4)
            .map(|b| format!("{b:02x}"))
            .collect::<String>();
        format!("{}#{}", descriptor.id, &hash[..8])
    }
}
