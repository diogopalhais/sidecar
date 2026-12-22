#!/usr/bin/env python3
# Adds Ward to iTerm's Toolbelt (View > Toolbelt > Ward) and opens the
# Toolbelt in every window: the ones open when iTerm starts and each new one.
# A window you close the Toolbelt in stays closed; only new windows get it.
# iTerm runs this at every launch from Scripts/AutoLaunch; the tool stays
# registered until iTerm quits. Needs iTerm's Python runtime
# (Scripts > Manage > Install Python Runtime).
import asyncio
import os
import re

import iterm2

SHOW_TOOLBELT = iterm2.MainMenu.View.Toolbelt.SHOW_TOOLBELT.value.identifier

REPO = "__WARD_REPO__"  # scripts/install.sh puts the folder here


def main_port():
    """Ward's port, from ports.env, or from your own ~/.claude/ward/ports.env."""
    port = 29273
    for path in (os.path.join(REPO, "ports.env"), os.path.expanduser("~/.claude/ward/ports.env")):
        try:
            with open(path, encoding="utf-8") as file:
                found = re.search(r"^\s*WARD_MAIN_PORT=[\"']?(\d+)", file.read(), re.M)
        except OSError:
            continue
        if found:
            port = int(found.group(1))
    return port


async def open_toolbelt(connection, app, window_id):
    """Opens the Toolbelt in one window, unless it is open already.

    The menu item acts on the key window, so the window comes to the front first.
    """
    window = app.get_window_by_id(window_id)
    if window is None:
        return
    if app.current_terminal_window is None or app.current_terminal_window.window_id != window_id:
        await window.async_activate()
        await asyncio.sleep(0.2)
    state = await iterm2.MainMenu.async_get_menu_item_state(connection, SHOW_TOOLBELT)
    if not state.checked:
        await iterm2.MainMenu.async_select_menu_item(connection, SHOW_TOOLBELT)


async def main(connection):
    await iterm2.tool.async_register_web_view_tool(
        connection, "Ward", "dev.ward.toolbelt", True, f"http://127.0.0.1:{main_port()}/"
    )

    app = await iterm2.async_get_app(connection)
    seen = set()

    # Windows open at launch. Bring the focused one back to the front at the end.
    focused = app.current_terminal_window
    for window in list(app.terminal_windows):
        seen.add(window.window_id)
        try:
            await open_toolbelt(connection, app, window.window_id)
        except Exception as error:
            print(f"Could not open the Toolbelt in {window.window_id}: {error}")
    if focused is not None and len(seen) > 1:
        await focused.async_activate()

    # New windows. A new tab or split in a window seen before changes nothing.
    async with iterm2.NewSessionMonitor(connection) as monitor:
        while True:
            session_id = await monitor.async_get()
            await asyncio.sleep(0.3)
            await app.async_refresh()
            session = app.get_session_by_id(session_id)
            if session is None:
                continue
            window, _tab = app.get_window_and_tab_for_session(session)
            if window is None or window.window_id in seen:
                continue
            seen.add(window.window_id)
            try:
                await open_toolbelt(connection, app, window.window_id)
            except Exception as error:  # A closed window must not stop the monitor.
                print(f"Could not open the Toolbelt in {window.window_id}: {error}")


iterm2.run_forever(main)
