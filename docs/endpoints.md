# The endpoints

What PocketGod talks to: an endpoint is a server on the computer that the phone reaches through Tailscale. Two
kinds, told apart by asking (below). Any model or agent that speaks one of them works. PocketGod on the computer brings one more agent with chats and runs, its own (`harness.md`), at
`/pocket-god/e/harness/...`.

## Reaching one

- **Through PocketGod on the computer** (`pc-side.md`): listed in its settings, reached at
  `/pocket-god/e/<id>/...` with the phone key; its own key is added on the computer and never reaches the phone;
  only the paths the settings allow pass.
- **Added on the phone**: Settings, Add endpoint. Its address is a path the computer's Serve shares (`tailscale
  serve --bg --set-path=/agent 8642`, then `/agent`: Serve takes the path off before passing it on), or a whole
  `https://` address. A key, when it asks for one, is kept on the phone and sent as `Authorization: Bearer <key>`.
  Serve shares a path with every device on the tailnet, with no key of its own.

## Which kind: asked

`GET <base>/api/sessions?limit=1`, then `GET <base>/v1/models` (8 s each), the first that answers JSON with a `data`
list decides; settings may name the kind instead (`"kind": "runs"` or `"chat"`). What the asking finds:

| Answer | State |
| --- | --- |
| `data` from `/api/sessions` | ready, agent (`runs`) |
| `data` from `/v1/models` | ready, a model's server (`chat`), with its models |
| 401 or 403 | it turns the key away |
| nothing (or PocketGod's 502 `endpoint_off`) | not answering |
| PocketGod's 503 `no_model` | the models' own server, with no model running (below) |
| anything else | answers, but not as either |

## The models' own server: shown as the model

When PocketGod on the computer starts models with launchers (`pc-side.md`), the endpoint on the port those models
answer on (`models.port`) is their server (often a small server in front of the model's, which the launchers start first). The phone never shows it as
itself. PocketGod's `/status` marks it `"models": true`, and the phone names it after the model that runs there, by its
launcher's name ("Big model (35B)"), or "Your model" when none runs. It is left out of Settings' endpoints; New
chat lists the models themselves, by their launchers' names; a chat with it alone is listed by the model that
answered. Which model runs is chosen in New chat or the model sheet. With none running, what is passed on to it is answered 503
`{"error": {"type": "no_model"}}`, and the phone says "No model is running on your computer", with Start one.

## A model's server (`chat`)

OpenAI-compatible, as most local model servers are:

- `GET /v1/models`: `{"data": [{"id": "<model>"}, ...]}`.
- `POST /v1/chat/completions {"model", "messages", "stream": true}`: server-sent events, each
  `data: {"choices": [{"delta": {"content": "...", "reasoning_content": "..."}}]}`, then `data: [DONE]`.
  `reasoning_content` (or `reasoning`) is thinking; so is `<think>...</think>` at the start of the content. A line
  starting with `:` is a comment (a server saying it waits); `data: {"error": {"message"}}` is an error.
- A photo is an `image_url` part (`data:image/jpeg;base64,...`) beside a `text` part in the user's message.

The chats with a model are kept on the phone and sent whole with each message.

## Agents with chats and runs (`runs`)

Your agent keeps the chats; PocketGod sends messages as runs and reads each run's events as they come.

| Route | What PocketGod does with it |
| --- | --- |
| `GET /api/sessions?source=api_server&limit=60` | The chats: `{"data": [{"id", "title", "preview", "last_active", ...}]}` |
| `POST /api/sessions {}` | A new chat: `{"session": {"id"}}` |
| `PATCH /api/sessions/<id> {"title"}`, `DELETE /api/sessions/<id>` | Rename, delete. A delete is done when the answer is 2xx (and not `"deleted": false`) or 404 with `"code": "session_not_found"`; anything else (no answer, a 409 while a turn goes on, PocketGod's own 404) and the phone keeps it as one to delete, hidden, asking again each time it lists the chats (0.0.24, `app.md`) |
| `GET /api/sessions/<id>/messages?inline_images=false&limit=1000` | The history: `{"data": [{"role": "user", "assistant", "tool" or "session_meta", "content", "reasoning", "tool_calls", "tool_call_id"}]}` |
| `POST /v1/runs {"input", "session_id"}` | A message: `{"run_id"}`; `input` is text, or one message with a text part and image parts |
| `GET /v1/runs/<id>/events?last_seq=<n>` | The run's events from `<n>+1`, as server-sent events: `data: {"event", "seq", ...}` |
| `GET /v1/runs/<id>` | Whether it still runs: `{"status": "queued", "running", "waiting_for_approval", "stopping", ...}`, and `error` when it failed |
| `POST /v1/runs/<id>/stop` | Stop |
| `POST /v1/runs/<id>/steer {"input"}` | (0.0.29) Words for the run while it works, read at its next step; 409 when it no longer takes them (the phone then sends them as a message) |
| `GET /v1/helpers` | (0.0.29) Answered by PocketGod on the computer, not passed on: `{"working": n}`, how many helpers (subagents) your agent has working in the background, from its `GET /health/detailed` (`active_delegations`); 404 when it doesn't say |
| `POST /v1/runs/<id>/approval {"request_id", "execution_generation", "choice": "once" or "deny"}` | Allow once, or Deny, a risky command it asked about |

The events: `message.delta` (text), `message.interim`, `tool.started` (`tool`, `preview`), `tool.completed`
(`duration`, `error`), `subagent.start` and `subagent.complete` (`subagent_id`, `goal`, `status`, `summary`,
`duration_seconds`: a helper inside the answer), `approval.request` (`prompt_id`,
`execution_generation`, `command`, `description`, and `ask`: what it wants to do, as "run this command"; the card
then reads "\<name> wants to \<ask>", or "wants to run this on your computer" without it), and the end:
`run.completed`, `run.cancelled`, `run.failed`, `run.interrupted`; each may carry `pending_steer`, words sent to steer
it that it never read (also in `GET /v1/runs/<id>`). A `delegate_task` whose result is `{"status": "dispatched", ...}`
sent its helpers to the background: the phone follows them with `GET /v1/helpers` (`app.md`, In 0.0.29).

Its answers may name a file it made as `MEDIA:<path>`: shown as a picture through PocketGod on the computer
(`/media`), when the path is in one of its pictures folders.

## Agents and the fence (0.0.6)

With a fence on the computer (`fence.md`, Windows), the phone uses only agents inside it: the ones PocketGod starts
there itself (`/e/<id>/...`, through a relay; `/status` marks them `"fenced": true`) and its own. An endpoint of the
`runs` kind outside it is marked `"fenced": false`, shown as "Not fenced", can't be picked for a new chat, isn't asked
for its chats, and what is sent to it is turned away: `403 {"error": {"type": "not_fenced"}}`. Models (`chat`) run no
tools and are passed on as before.
