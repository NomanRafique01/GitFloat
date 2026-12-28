# Windows native apps (WPF, WinForms, WinUI/UWP) — retrofit patterns

## Detection (run before converting anything)

Search the codebase for:
- `Width="\d+"` / `Height="\d+"` on `Window`, `Grid`, `StackPanel`, or other
  structural XAML elements (not on genuinely fixed small elements like a
  16px icon `Image`).
- `new Size(\d+,\s*\d+)` / `this.Size = new Size(...)` / `Location = new
  Point(...)` in WinForms code-behind.
- `ColumnDefinition`/`RowDefinition` with literal `Width="200"` instead of
  `Width="*"` or `Width="Auto"`.
- Absence of `MinWidth`/`MinHeight` on the main `Window`/`Form`.
- Absence of `PerMonitorV2` DPI awareness in `app.manifest`.
- Controls placed with `Anchor = AnchorStyles.None` and manual
  `Location`/`Size` instead of a layout panel.

## Before → after

| Hardcoded pattern | Dynamic replacement |
|---|---|
| `<Window Width="1280" Height="800">` with no `MinWidth`/`MinHeight` | `<Window Width="1280" Height="800" MinWidth="960" MinHeight="600">` and size the initial value from `SystemParameters.WorkArea` in code-behind instead of a literal. |
| `<ColumnDefinition Width="280"/>` for a sidebar | `<ColumnDefinition Width="Auto" MinWidth="220" MaxWidth="320"/>` or `Width="*"` with `SharedSizeGroup` if it must align with a sibling row. |
| `this.Size = new Size(1280, 800);` (WinForms) | `this.Size = new Size((int)(Screen.PrimaryScreen.WorkingArea.Width*0.8), (int)(Screen.PrimaryScreen.WorkingArea.Height*0.8)); this.MinimumSize = new Size(960, 600);` |
| `control.Location = new Point(20, 40);` on a structural control | Replace manual positioning with the control's parent being a `TableLayoutPanel`/`FlowLayoutPanel`, or `Anchor`/`Dock` set appropriately. |
| No DPI awareness declared | Add `<dpiAwareness>PerMonitorV2</dpiAwareness>` to `app.manifest`; set `Form.AutoScaleMode = AutoScaleMode.Dpi` for WinForms. |
| Raster toolbar icon (`.ico`/`.png` at one resolution) | XAML vector icon (`Path`/`Viewbox`) or a multi-resolution icon set. |

## Do not touch while converting these

Event handler method bodies (`Click`, `Changed`, `Command` implementations),
view-model logic, data binding *sources* (only container sizing around the
bound control, never the binding itself), file/DB access code.
