# Qt apps (Qt Widgets, QML, PySide/PyQt) — retrofit patterns

## Detection (run before converting anything)

Search the codebase for:
- `resize(\d+,\s*\d+)` / `setGeometry(\d+,\s*\d+,\s*\d+,\s*\d+)` on the main
  window or other structural widgets.
- `move(\d+,\s*\d+)` on widgets that should be laid out, not positioned.
- Widgets added without a layout manager (no `setLayout(...)` / no
  parent `QLayout`), or `setFixedWidth`/`setFixedHeight` on containers that
  should flex.
- Absence of `setMinimumSize(...)` on the main window.
- QML items with literal `width:`/`height:` instead of `Layout.*`
  properties or `anchors`.
- Manual `QPainter`/custom-draw code that doesn't reference
  `devicePixelRatio()`.

## Before → after

| Hardcoded pattern | Dynamic replacement |
|---|---|
| `resize(1280, 800);` in constructor, no minimum set | `const QRect avail = QGuiApplication::primaryScreen()->availableGeometry(); resize(avail.width()*0.8, avail.height()*0.8); setMinimumSize(960, 600);` |
| `sidebar->setFixedWidth(280);` | `sidebar->setMinimumWidth(220); sidebar->setMaximumWidth(320); layout->setStretch(sidebarIndex, 0); layout->setStretch(contentIndex, 1);` |
| `widget->move(20, 40); widget->resize(200, 100);` on a structural widget | Add the widget to a `QVBoxLayout`/`QHBoxLayout`/`QGridLayout` on its parent instead, with an appropriate `QSizePolicy`. |
| QML `width: 280` on a panel | `Layout.preferredWidth: 280; Layout.minimumWidth: 220; Layout.maximumWidth: 320` inside a `RowLayout`/`ColumnLayout`. |
| Custom `QPainter::drawPixmap(...)` at a fixed pixel size | Scale by `devicePixelRatioF()` and draw/load the vector or multi-resolution asset at the effective scale. |

## Do not touch while converting these

Slot/signal implementations, model/view data logic (`QAbstractItemModel`
subclasses), file/network I/O, business logic in controller classes — only
the layout/sizing code around them.
