# Recipes: how PocketGod's setup finds, installs and fences agents

PocketGod's setup (`setup.cmd`, `launch/setup.py`) knows agents only through recipes: one JSON file for each, which
says where it is usually installed, how to install it, and how PocketGod starts it inside the fence. The setup
reads every `*.json` in:

1. this folder (`recipes/` beside `setup.cmd`);
2. `recipes\` in PocketGod's own folder on the computer (beside `pocket-god.json`);
3. the folders the answers name (`"recipes"`: docs/setup.md, "Answers in a file"), kept in the settings' `setup` part
   for the next run.

The first recipe of a name wins. A recipe's file name is its id: what the answers' `"yes"` names to install it.

## A recipe

```json
{
  "name": "My agent",
  "kind": "agent",
  "about": "agents with commands and skills, started inside the fence",
  "find": ["%LOCALAPPDATA%/my-agent/bin/my-agent.exe", "~/my-agent/bin/my-agent", "my-agent"],
  "install": {"windows": ["powershell", "-NoProfile", "-Command", "irm https://example.org/install.ps1 | iex"],
              "other": ["sh", "-c", "curl -fsSL https://example.org/install.sh | sh"]},
  "fence": {
    "name": "My agent",
    "start": ["<<found>>", "serve"],
    "home": "my-agent-home",
    "env": {"MY_AGENT_HOME": "<<home>>", "MY_AGENT_PORT": "<<port>>", "MY_AGENT_KEY": "<<key>>"},
    "files": {"settings.yaml": {"text": "model: <<model_url>>/v1\nwork: <<write>>\n"},
              "RULES.md": {"copy": "<<found_home>>/RULES.md"}},
    "ready": "/api/sessions?limit=1",
    "reads": ["<<found_home>>/runtime"]
  },
  "told_in": "RULES.md"
}
```

| Field | What it is |
| --- | --- |
| `name` | Its name, as the report and the phone show it. |
| `kind` | `agent`: started inside the fence, so the phone can use it. `tool`: only found or installed (one used elsewhere, an editor's extension say), and named in the report. |
| `about` | One line, shown before an install is asked. |
| `find` | Where it is usually installed, the first that is there: paths with `~`, `%VARIABLES%` and `*`, or a bare program name looked for on the PATH. Nothing off limits is ever looked in. |
| `install` | The command that installs it: `windows`, and `other` (macOS, Linux). Shown in full, and run only on your yes. `<<home>>` in it: a folder of its own where PocketGod keeps what it fetches. |
| `needs` | A program the install or the check needs: `{"name": "...", "find": [...]}`; `<<needs>>` in `install` and `check` is where it was found. |
| `check` | For a `tool`: a command that says whether it is there (`argv`), and the words its answer has when it is (`has`). |
| `fence` | Its entry in the settings' `fence.agents` (docs/fence.md), made when it is found and has none yet. Put in when made: `<<found>>` (the program found), `<<found_dir>>` (its folder), `<<found_home>>` (the folder above that) and `<<model_url>>` (the first chat model's address). Put in at each start, by PocketGod: `<<home>>`, `<<write>>`, `<<port>>`, `<<key>>`, `<<folders>>` and the rest docs/fence.md lists. |
| `told_in` | The file of its `fence.files` where it is told its folders: the setup adds `<<folders>>` there (as `append`) when none of its files has it. |

Agents already in the settings are never made again: the setup only checks that their programs are there, and adds
what they are told at each start when that is missing.
