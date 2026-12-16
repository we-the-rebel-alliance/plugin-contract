# Audit report for Ana Silva

## @we-the-rebel-alliance/harbour-plugin 0.0.0

Manifest: sha256:39a8cbf3870b847ce7c64fc09e28c3f1f03df62c023b97edb369eda833f7c315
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

Manifest: sha256:58105668f8e9bb37bbdb24b767ff7115252aa64e5dc2859d2c310a3c059c0368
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

Manifest: sha256:6b9d706eb440b7ed6f25ba9a8c5dd4cfec9f849707469f8175d179a0d1b9176c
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
