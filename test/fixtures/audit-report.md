# Audit report for Ana Silva

## @we-the-rebel-alliance/harbour-plugin 0.0.0

Manifest: sha256:8cc7917be68a70b8dfce1aca83f7e384cd08b8ac1a0721044fad4cc87355bcc6
Access: read-only

### Methods

| Method | Class | Declared effect | Access |
| --- | --- | --- | --- |
| status | read | none | runs |
| probe | read | none | runs |
| events_list | read | none | runs |
| read_note | read | none | runs |
| list_spaces | read | none | runs |

### What it may read

| Source | Method | Operations | Accounts | Private | Cost | Grant |
| --- | --- | --- | --- | --- | --- | --- |
| harbour.notes | events_list | harbour.users.get, harbour.notes.list, harbour.notes.get | optional | yes | free | notes on work, scope {"spaces":["space-research"]}, granted 2026-11-20T10:00:00.000Z by Ana Silva (disabled) |

### What it may do

No actions.

## @we-the-rebel-alliance/trellis-plugin 0.0.0

Manifest: sha256:2866678614822859a9f977f6eb539322804bf76d484063dabd9b33cd8f22546d
Access: ask-changes

### Methods

| Method | Class | Declared effect | Access |
| --- | --- | --- | --- |
| status | read | none | runs |
| probe | read | none | runs |
| events_list | read | none | runs |
| read_thread | read | none | runs |
| list_channels | read | none | runs |
| channels_overview | read | none | runs |
| mcp:* | read | none | runs |

### What it may read

| Source | Method | Operations | Accounts | Private | Cost | Grant |
| --- | --- | --- | --- | --- | --- | --- |
| trellis.messages | events_list | trellis.users.get, messages_search, messages_read | optional | yes | free | digest on personal, scope {"channels":["C-RESEARCH"]}, granted 2026-11-20T10:05:00.000Z by Ana Silva (stale) |
| trellis.channels | channels_overview | trellis.channels.list | optional | no | free | no grant |

### What it may do

No actions.

## @we-the-rebel-alliance/glyph-plugin 0.0.0

Manifest: sha256:e801a7525f972072a20688cae541778f3f45226e407651283e93c628769aa501
Access: all

### Methods

| Method | Class | Declared effect | Access |
| --- | --- | --- | --- |
| status | read | none | runs |
| word_count | read | none | runs |
| read_note | read | none | runs |
| plan_write_note | read | none | runs |
| write_note | write | none | runs |

### What it may read

No sources.

### What it may do

No actions.

## Problems

- **problem:** the plugin "ghost" is not installed. notes on work, scope {}, granted 2026-11-20T10:10:00.000Z by Ana Silva
