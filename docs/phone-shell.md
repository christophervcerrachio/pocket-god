# The phone's shell (0.0.25)

A terminal built into PocketGod, the same on an iPhone and on Android, over the two folders agents share on the
phone (`phone-files.md`): `/Downloads`, the one place it writes, and `/PocketGod`, PocketGod's own folder, read only.
Agents use it as a tool (`phone_shell`); you use it in Settings > This phone > **Terminal**. Its code is
`src/shell.js` (`PGShell`), in the page; the page keeps one session for each agent and one for you
(`shellFor`, `myShell` in `src/app.js`).

```
any agent: phone_shell {"command": "unzip -l App.ipa | tail -1"}
   -> the door (its level for Terminal: Off refused, Ask asks you first)
   -> the page: that agent's session runs the line (pipes, its own commands, in JavaScript)
        each file it opens, writes or lists: the app's file operations ({files: {op, ...}}: phone-files.md)
        curl, wget: the app's web request (fetch), asking as phone_fetch does; open: as phone_open does
   <- what it wrote, what it said wrong, "(exit code <n>)" when it failed
```

## Why a shell of its own

- **No program is started on the phone.** The commands are written in JavaScript and run in the page, as a-Shell's
  run inside its own app, so the shell is the same however the app is installed (TrollStore, or signed with an Apple
  ID: an app in its sandbox may not start programs) and on Android, where the phone's own `sh` would run as PocketGod,
  able to read what PocketGod keeps (the computer's address and its key) and every other file of PocketGod's own.
- **It sees only the two folders.** Every path goes through the app's file operations, held to the same rules as the
  file tools: `/` holds `Downloads` and `PocketGod`, nothing above them, nothing outside them (`cd /var`: "no such
  folder (this shell sees /Downloads and /PocketGod)").
- **rm deletes nothing.** `rm` and `rmdir` move what they are given to PocketGod › Trash (a folder of PocketGod's
  own, read only here); you empty it in the Files app (Android: PocketGod's place in Files). As in any shell, `>`,
  `cp` and `mv` onto a file in Downloads replace it (`cp -n` and `mv -n` leave it); a folder is never replaced.

## Its folders

| Path | What | Here |
| --- | --- | --- |
| `/` | the two folders | listed, nothing else |
| `/Downloads` (also `~`) | PocketGod › Downloads, where a session starts | read and written |
| `/PocketGod` | PocketGod's own folder (its Downloads listed on its own) | read only: writing, moving out or removing refused ("read only here") |
| `/PocketGod/Trash` | what `rm` moved there | read only |

A session keeps its folder between command lines, and between starts of the app (`shell.cwd.<agent>` on the phone).

## The commands (98)

`help` lists them by group; `help <command>` says how one is used.

| Group | Commands |
| --- | --- |
| Folders and files | `ls` (-l -a -h -R -t -S -r -d -F), `cd` (`cd -`), `pwd`, `tree`, `find` (-name -iname -path -type -size -mtime -mmin -maxdepth -mindepth -empty, `!` or -not, -o, -print, -exec ... {} ; or +, -delete: to the Trash), `du`, `df` (the room on the phone), `stat`, `file`, `mkdir` (-p), `rmdir`, `touch`, `cp` (-r -n -v), `mv` (-n -v), `rm` (-r -f), `basename`, `dirname`, `realpath`, `readlink` |
| Reading | `cat` (`less`, `more`), `head`, `tail` (-n +N), `wc`, `nl`, `tac`, `rev`, `strings`, `xxd` (`hexdump -C`, `od`), `cmp`, `diff` (-u -q) |
| Text | `grep` (`egrep`, `fgrep`: -i -v -n -c -l -L -r -E -F -w -x -o -h -H -q -s -m -A -B -C -e), `sed` (s with g, i, p and a number; y, d, p, q, =, a, i, c; at a line, `$`, a /pattern/, a range, `!`; -n -E -i -e), `awk` (-F -v; patterns and actions, `$0 $1 NF NR`, print, printf, if, for, for-in, while, arrays, `length substr index split sub gsub match sprintf tolower toupper int sqrt exp log sin cos atan2 rand srand`, BEGIN and END), `sort` (-r -n -h -u -f -k -t -o), `uniq` (-c -d -u -i), `cut`, `tr` (-d -s -c, ranges and classes), `paste`, `column -t`, `tee` (-a), `xargs` (-n -I -0 -d) |
| Data | `base64` (-d), `md5sum`, `sha1sum`, `sha256sum`, `sha384sum`, `sha512sum`, `jq` (-r -c; `.key`, `.[n]`, `.[]`, `|`, `,`, comparisons, `and`, `or`, `not`, `keys`, `values`, `length`, `type`, `map`, `select`, `has`, `to_entries`, `from_entries`, `add`, `first`, `last`, `sort`, `unique`, `reverse`, `join`, `split`, `test`, `tostring`, `tonumber`, `ascii_downcase`, `ascii_upcase`, `empty`, `paths`) |
| Archives | `unzip` (-l -o -q -d; also an .ipa or an .apk: DEFLATE read here, each file held to its check sum), `zip` (-r -q -j; files stored as they are), `tar` (-c -t -x, -z, -v, -f, -C), `gzip` (-c -k; stored, not squeezed), `gunzip`, `zcat` |
| The phone | `curl` (-s -L -I -i -f -X -H -d --json -o -O -w -m), `wget` (-O -q), `open` (a file: the share list; a link: the phone's app for it), `uname`, `hostname` (which phone), `whoami` (its agent's name, or you), `date` |
| The shell | `echo`, `printf`, `test` and `[`, `true`, `false`, `:`, `sleep`, `seq`, `expr`, `env`, `export`, `unset`, `set` (-e, `--`), `read` (-r), `exit`, `break`, `continue`, `sh` and `bash` (-c, or a script with its arguments), `source` and `.`, `which`, `type`, `command -v`, `help`, `clear` |

`chmod`, `chown` and `chgrp` say that who may read and write the phone's files is the phone's own to say; `ln` says
links aren't made here (`cp` copies).

## The shell's own words

- Quotes (`'...'`, `"..."`, `/`), variables (`$x`, `${x}`, `${x:-word}`, `${x:=word}`, `${x:+word}`, `${x:?word}`,
  `${#x}`, `${x%pat}`, `${x%%pat}`, `${x#pat}`, `${x##pat}`), `$?`, `$#`, `$@`, `$1`..., `$HOME`, `$PWD`, `$USER` (its
  agent's name, or you).
- `$(...)` and backquotes, `$((...))` (integers: `+ - * / % **`, comparisons, `&& ||`, bit operators, `?:`).
- Pipes (`|`), `&&`, `||`, `;`, `!`; groups `{ ...; }` and `( ... )` (its folder and variables its own).
- `if`/`elif`/`else`, `for name in ...`, `while`, `until`, `break n`, `continue n`.
- Redirections: `>`, `>>`, `<`, `2>`, `2>&1`, `&>`, `&>>`, here-documents (`<<END`, `<<'END'`, `<<-END`).
- Globs (`*`, `?`, `[...]`) in the two folders, and braces (`{a,b}`, `{1..5}`).
- Not part of it, each said so (exit code 2), most with what to do instead: `case` ("if and elif are"), `&` (running
  in the background), functions ("put the commands in a script and run it with sh script"), arrays ("a list in one
  variable, words apart, goes through for"), `for ((...))` ("for i in $(seq 1 10) counts"), `select`, and
  `${x/pat/text}` (said as it runs: "not something this shell expands").

## What it may do, and its limits

- **Writing**: only in `/Downloads`: `>`, `>>`, `tee`, `cp`, `mv`, `mkdir`, `touch`, `zip`, `unzip -d`, `tar -x`,
  `gzip`, `curl -o` and `wget -O` (a file of any kind, written whole or added to, through `write` and `put`).
- **The web**: `curl` and `wget` make the phone's own web request (`fetch`), held to its agent's level for Web
  requests (Off refused: "Web requests: off for \<agent> on this phone (Settings > Agents > \<agent> > On this phone)";
  Ask asks you first: "turned down on the phone (GET \<address>)" when you don't allow it).
- **Opening**: `open` held to its agent's level for Opening links and files, as `phone_open` is; an install link
  (TrollStore's) is refused: "to hand over an app, put its .ipa or .apk in /Downloads and open the file".
- **Your own session** in the Terminal asks nothing: it is you.
- **Time and steps**: a command line from agents has 100 seconds (yours 120), and 200,000 commands and loop turns; then
  it stops, exit code 124 ("sh: stopped: out of time", or "more than 200000 steps").
- **Size**: a command reads a file whole up to 64 MB; it reads and writes the app's files 2 MB at a time; what a
  command writes is kept up to 16 MB (the rest counted and said); agents get 100 kB of it back (its start and end,
  what was left out said in between), the Terminal keeps 20,000 characters of each.
- **Output that isn't text** is described, not shown ("1465 bytes that aren't text: send them to a file in
  /Downloads instead, with > name").
- **Exit codes**: 0 done; 1 a command's own failure; 2 a line it can't read ("a \" is never closed"); 124 out of time;
  127 a command it doesn't have ("not found (help lists the commands this shell has)").

## The Terminal (Settings > This phone > Terminal)

Every command line run on this phone, newest last, the 200 latest kept on the phone (`terminal`): who ran it (an
agent by its name, or you), when, the folder it ran in, the line, what it wrote (red: what it said wrong) and its exit
code when it failed. Agents' lines show as they come back. A line tapped is put back in the field, to run again or
change. At the bottom, the field, after your session's folder (`/Downloads $`, "help" in it while empty): your own
line, run with the keyboard's Go. **Clear** at the top right (and `clear`) empties the screen. In a browser rather
than the app, it says to open PocketGod's app.
