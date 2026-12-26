// macOS package only (tools/app/build_mac.py): a connection that stands as long as this window is open. T-Flight.command ends
// the local server when it is gone.
new EventSource('/mac-alive');
