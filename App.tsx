import { mount, platform } from "nsh";
import { AppShell } from "./src/shell/AppShell";
import { MobileShell } from "./src/mobile/MobileShell";

mount(platform.desktop ? AppShell : MobileShell);
