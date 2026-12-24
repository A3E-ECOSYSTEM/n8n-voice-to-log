param([string]$N8n = 'n8n')
# Starts a separate n8n for the tests: own folder, own port, nothing shared with your real one.
$env:N8N_USER_FOLDER = Join-Path $env:TEMP 'n8n-voice-to-log-test'
$env:N8N_PORT = '5699'
$env:N8N_LISTEN_ADDRESS = '127.0.0.1'
$env:N8N_DIAGNOSTICS_ENABLED = 'false'
$env:N8N_VERSION_NOTIFICATIONS_ENABLED = 'false'
$env:N8N_PERSONALIZATION_ENABLED = 'false'
& $N8n import:workflow --input="$PSScriptRoot\..\workflow\voice-to-log.json"
& $N8n publish:workflow --id=voicetolog000001
& $N8n start
