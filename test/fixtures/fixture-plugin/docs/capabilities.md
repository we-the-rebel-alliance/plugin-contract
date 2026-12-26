# Capabilities

<!-- generated:capabilities -->
### Methods

| Method | Class | Accounts | Operations |
|---|---|---|---|
| `status` | read | none | none |
| `probe` | read | optional | `fixture.users.get` |
| `events_list` | read | optional | `fixture.messages.list`, `fixture.users.get` |
| `read_message` | read | optional | `fixture.messages.get` |
| `list_channels` | read | optional | `fixture.channels.list` |
| `plan_send` | read | optional | `fixture.messages.create` |
| `send_message` | send | optional | `fixture.messages.create` |
| `plan_write_note` | read | optional | `fixture.notes.create` |
| `write_note` | write | optional | `fixture.notes.create` |
| `plan_delete_note` | read | optional | `fixture.notes.delete` |
| `delete_note` | delete | optional | `fixture.notes.delete` |
| `plan_share_note` | read | optional | `fixture.notes.share` |
| `share_note` | share | optional | `fixture.notes.share` |
| `pinned_status` | read | none | none |
| `mcp:list_files` | read | none | none |

### Sources

| Source | Kind | Reads or output | Method | Category | Private | Operations | Cost |
|---|---|---|---|---|---|---|---|
| `fixture.messages` | events | `message` | `events_list` | chat | true | `fixture.messages.list`, `fixture.users.get` | free |
| `fixture.channels` | snapshot | `x-fixture/channels` | `list_channels` | chat | true | `fixture.channels.list` | free |

### Actions

| Action | Effects | Preview | Commit |
|---|---|---|---|
| `fixture.messages.send` | notify | `plan_send` | `send_message` |

### Bus events

`rpc.fixture.changed`, `rpc.fixture.status`, `rpc.fixture.account`
<!-- /generated:capabilities -->
