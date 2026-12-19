#!/usr/bin/env python3
# Adds Sidecar to iTerm's Toolbelt (View > Toolbelt > Sidecar).
# iTerm runs this at every launch from Scripts/AutoLaunch; the tool stays
# registered until iTerm quits. Needs iTerm's Python runtime
# (Scripts > Manage > Install Python Runtime).
import iterm2


async def main(connection):
    await iterm2.tool.async_register_web_view_tool(
        connection, "Sidecar", "dev.sidecar.toolbelt", True, "http://127.0.0.1:4317/"
    )


iterm2.run_until_complete(main)
