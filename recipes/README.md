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
    "files": {"settings.yaml": {"text": "model: <<model_url>>/v1\nwork: <<write>>\nask_first: <<setting:commands>>\n"},
              "RULES.md": {"copy": "<<found_home>>/RULES.md"}},
    "settings": {"commands": {"kind": "pick", "name": "Commands", "default": "ask",
                              "picks": {"ask": {"name": "Ask about risky ones", "gives": "true"},
                                        "all": {"name": "Allow all", "gives": "false"}}}},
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
| `install` | The command that installs it: `windows`, and `other` (macOS, Linux). Shown in full, and run only on your yes. `<<home>>` in it: a folder of its own where PocketGod keeps what it fetches. Or one file to fetch: `{"download": {"url": "https://...", "sha256": "<its SHA-256>", "to": "<where it goes, under its name>", "readme": "<what it is>"}}`, fetched only on your yes and kept only if its SHA-256 is the recipe's (else left beside it as `.download`, unused, and said), with a `README.md` beside it saying what it is, its address and its SHA-256. |
| `needs` | A program the install or the check needs: `{"name": "...", "find": [...]}`; `<<needs>>` in `install` and `check` is where it was found. |
| `check` | For a `tool`: a command that says whether it is there (`argv`), and the words its answer has when it is (`has`). |
| `fence` | Its entry in the settings' `fence.agents` (docs/fence.md), made when it is found and has none yet. Put in when made: `<<found>>` (the program found), `<<found_dir>>` (its folder), `<<found_home>>` (the folder above that), `<<model_url>>` (the first chat model's address) and `<<tool:ID>>` (where the `tool` of recipe ID was found: an env value naming a tool that isn't there is left out until it is). Put in at each start, by PocketGod: `<<home>>`, `<<write>>`, `<<port>>`, `<<key>>`, `<<folders>>` and the rest docs/fence.md lists. A file of its `files` marked `"refresh": true` is kept as the recipe has it (below). |
| `fence.settings` | (0.0.18) What the phone may change of it, in Settings > Agents: each setting a `pick` (one of its picks), `switches` (which are on), `list` (lines of words) or `seconds` (one of its picks), with its `name`, an `about` line and its `default` (`launch/agents.py` says each kind, with an example). Its `start`, `env` and files take each as `<<setting:ID>>`, filled in at each start with what the phone chose, in the recipe's words (a pick's `gives`, as written). Kept as the recipe has it. |
| `told_in` | The file of its `fence.files` where it is told its folders: the setup adds `<<folders>>` there (as `append`) when none of its files has it. |

Agents already in the settings are never made again; the setup brings each up to its recipe: a file of its `files`
the entry lacks is added, one marked `"refresh": true` is made the recipe's again (keeping the folders line the setup
added to it), an env name it lacks is added, and its `settings` are made the recipe's; it adds what they are told at each start when that is missing, and
says what it brought up. `--check` says what is behind and changes nothing.

Tools come first: agents' recipes may need one (`<<tool:ID>>`). For example, a shell agents can run inside the
fence, where Git's bash can't start (docs/fence.md, "A shell inside"):

```json
{
  "name": "BusyBox",
  "kind": "tool",
  "about": "One program with a shell and Unix tools: the shell agents run commands with inside the fence",
  "find": ["%LOCALAPPDATA%/Programs/busybox/bash.exe"],
  "install": {"download": {"url": "https://frippery.org/files/busybox/busybox-w64-FRP-5579-g5749feb35.exe",
                           "sha256": "1255109d6335adf8374888f9c9fc70221f098cb6bf03f183e710e71179ecad78",
                           "to": "%LOCALAPPDATA%/Programs/busybox/bash.exe",
                           "readme": "BusyBox for Windows (frippery.org), saved as bash.exe: run as bash, its ash shell."}}
}
```

and in that agent's `fence.env`, the variable it finds its bash by, `"MY_AGENT_BASH": "<<tool:busybox>>"`.
