# The phone's shell (0.0.25, whole since 0.0.26)

A terminal built into PocketGod, the same on an iPhone and on Android, over the two folders agents share on the
phone (`phone-files.md`): `/Downloads`, the one place it writes, and `/PocketGod`, PocketGod's own folder, read only.
Agents use it as a tool (`phone_shell`); you use it in Settings > This phone > **Terminal**. Its code is
`src/shell.js` (`PGShell`), in the page; the page keeps one session for each agent and one for you
(`shellFor`, `myShell` in `src/app.js`). Since 0.0.26 it speaks bash's language whole (functions, arrays, `case`,
`[[ ]]`, jobs, traps and the rest) and reads the phone itself: where it is, its sensors, its network, the Bluetooth
devices and NFC tags around it.

```
any agent: phone_shell {"command": "unzip -l App.ipa | tail -1"}
   -> the door (its level for Terminal: Off refused, Ask asks you first)
   -> the page: that agent's session runs the line (pipes, its own commands, in JavaScript)
        each file it opens, writes or lists: the app's file operations ({files: {op, ...}}: phone-files.md)
        curl, wget, dig: the app's web request (fetch), asking as phone_fetch does; open: as phone_open does
        location, sensors, network, bluetooth, nfc, notify: the app's own (locate, sense, network...), each asking
          at its agent's level for that item, as the tools do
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
- **rm deletes nothing.** `rm` and `rmdir` move what they are given to PocketGod > Trash (a folder of PocketGod's
  own, read only here); you empty it in the Files app (Android: PocketGod's place in Files). As in any shell, `>`,
  `cp` and `mv` onto a file in Downloads replace it (`cp -n` and `mv -n` leave it); a folder is never replaced.
- **The phone through the app.** Its sensors, network, Bluetooth, NFC, where it is and notifications come from the
  app's own operations, each held to its agent's level for that item, as the tools are (`phone-files.md`).

## Its folders

| Path | What | Here |
| --- | --- | --- |
| `/` | the folders | listed, nothing else |
| `/Downloads` (also `~`) | PocketGod > Downloads, where a session starts | read and written |
| `/Apps` (0.0.30) | PocketGod > Apps, the apps it houses, a folder each (`apps.md`); an app's own session starts in its folder | read and written; `/Apps` itself stays (not removed or moved) |
| `/PocketGod` | PocketGod's own folder (its Downloads listed on its own) | read only: writing, moving out or removing refused ("read only here") |
| `/PocketGod/Trash` | what `rm` moved there | read only |
| `/Downloads/.tmp` | where `mktemp` makes its files (`$TMPDIR`) | read and written |
| `/dev/null`, `/dev/stdin`, `/dev/fd/N` | as in any shell (`/dev/fd/N`: a `<(...)`'s output) | |

A session keeps its folder between command lines, and between starts of the app (`shell.cwd.<agent>` on the phone);
its variables, functions, aliases and jobs last while the page is open.

## The commands (154)

`help` lists them by group; `help <command>` says how one is used, and `help if` (or `[[`, `for`, `while`, `case`,
`select`, `function`, `time`) how the shell's own words are written.

| Group | Commands |
| --- | --- |
| Folders and files | `ls` (-l -a -h -R -t -S -r -d -F), `cd` (`cd -`), `pwd`, `pushd`, `popd`, `dirs`, `tree`, `find` (-name -iname -path -type -size -mtime -mmin -maxdepth -mindepth -empty, `!` or -not, -o, -print, -exec ... {} ; or +, -delete: to the Trash), `du`, `df` (the room on the phone), `stat`, `file`, `mkdir` (-p), `rmdir`, `touch`, `cp` (-r -n -v), `mv` (-n -v), `rm` (-r -f), `ln`, `chmod`, `chown`, `chgrp` (each says what the phone does instead), `mktemp` (-d), `dd` (if= of= bs= count= skip= seek=), `split` (-l -b -d), `basename`, `dirname`, `realpath`, `readlink` |
| Reading | `cat` (`less`, `more`), `head`, `tail` (-n +N), `wc`, `nl`, `tac`, `rev`, `strings`, `xxd` (`hexdump -C`, `od`), `cmp`, `diff` (-u -q), `comm` (-1 -2 -3, joined as -12) |
| Text | `grep` (`egrep`, `fgrep`: -i -v -n -c -l -L -r -E -F -w -x -o -h -H -q -s -m -A -B -C -e), `sed` (s with g, i, p and a number; y, d, p, q, =, a, i, c; at a line, `$`, a /pattern/, a range, `!`; -n -E -i -e), `awk` (-F -v; patterns and actions, `$0 $1 NF NR`, print, printf, if, for, for-in, while, arrays, `length substr index split sub gsub match sprintf tolower toupper int sqrt exp log sin cos atan2 rand srand`, BEGIN and END), `sort` (-r -n -h -u -f -k -t -o), `uniq` (-c -d -u -i), `cut`, `tr` (-d -s -c, ranges and classes), `paste`, `join` (-t -1 -2), `column -t`, `fold` (-w -s), `fmt` (-w), `expand` (-t), `unexpand` (-a -t), `tee` (-a), `xargs` (-n -I -0 -d) |
| Numbers and data | `bc` (exact to any number of digits: `scale`, `ibase`, `obase`, `sqrt()`, `length()`, `scale()`, variables, comparisons; `-l` adds `s() c() a() l() e()` and scale=20), `expr`, `factor`, `seq`, `shuf` (-n -e -i), `base64` (-d), `md5sum`, `sha1sum`, `sha256sum`, `sha384sum`, `sha512sum`, `jq` (-r -c; `.key`, `.[n]`, `.[]`, `|`, `,`, comparisons, `and`, `or`, `not`, `keys`, `values`, `length`, `type`, `map`, `select`, `has`, `to_entries`, `from_entries`, `add`, `first`, `last`, `sort`, `unique`, `reverse`, `join`, `split`, `test`, `tostring`, `tonumber`, `ascii_downcase`, `ascii_upcase`, `empty`, `paths`) |
| Archives | `unzip` (-l -o -q -d; also an .ipa or an .apk: DEFLATE read here, each file held to its check sum), `zip` (-r -q -j; files stored as they are), `tar` (-c -t -x, -z, -v, -f, -C), `gzip` (-c -k; stored, not squeezed), `gunzip`, `zcat` |
| The web | `curl` (-s -L -I -i -f -X -H -d --json -o -O -w -m), `wget` (-O -q), `dig` (+short, a type: A AAAA MX TXT NS CNAME...; an address: its name), `host`, `nslookup` (DNS over HTTPS from the phone: `cloudflare-dns.com`), `open` (a file: the share list; a link: the phone's app for it) |
| The phone | `location`, `sensors`, `battery`, `network`, `ifconfig`, `ip a`, `wifi`, `bluetooth` (`ble`; seconds, 8 when left out, 30 at most), `traffic` (0.0.36), `nfc`, `notify` (each `-j` for the phone's own answer as JSON, where it has one: below), `uname`, `hostname` (which phone), `whoami` (its agent's name, or you), `nproc`, `date`, `cal` |
| The shell | `echo`, `printf` (-v), `test` and `[`, `true`, `:`, `false`, `sleep`, `timeout`, `yes`, `env`, `printenv`, `export`, `local`, `declare` and `typeset` (-a -A -i -r -x -g -p -f), `readonly`, `unset` (-v -f, an item: `unset 'a[2]'`), `set` (-e -u -x -o pipefail, `--`), `shopt` (nothing to change), `read` (-r -a -p -n -N -d -s -t), `mapfile` and `readarray` (-t -n -s), `let`, `shift`, `getopts`, `eval`, `alias`, `unalias`, `trap` (EXIT), `wait`, `jobs`, `kill`, `ps`, `history`, `return`, `exit`, `break`, `continue`, `sh` and `bash` (-c, or a script with its arguments), `source` and `.`, `which`, `type` (-t), `command` (-v; a command past a function of the same name), `help`, `clear` |

`ln` says links aren't made here (`cp` copies); `chmod`, `chown` and `chgrp` that who may read and write the phone's
files is the phone's own to say. `ps` lists the shell and its jobs: no program of the phone runs here.

## The phone's own commands

Each asks the app for one of its operations (`phone-files.md`, The phone itself), held to its agent's level for that
item (below); `-j` prints the app's whole answer as JSON, for `jq`.

| Command | Item | What it prints |
| --- | --- | --- |
| `location` | Location | latitude, longitude, how close, altitude, speed (km/h), heading |
| `sensors` | Sensors and battery | gravity, acceleration, rotation, compass, air pressure, steps since midnight, light and proximity, battery, storage, memory (the phone's total and free, and what PocketGod may still use, on its own line), the same on both phones since 0.0.27, heat, which phone, and what it can't read now |
| `battery` | Sensors and battery | how full, charging or not, Low Power Mode |
| `network` | Network and Wi-Fi | each connection (Wi-Fi, mobile data, VPN, hotspot...) and its addresses; the one in use and its DNS servers; the Wi-Fi it is on, with its signal; its mobile network |
| `ifconfig [name]`, `ip a` | Network and Wi-Fi | the connections as those commands print them (`inet ... netmask 0xffffff00`, `inet6 ... prefixlen 64`; `inet 192.168.1.23/24`) |
| `wifi` | Network and Wi-Fi | the Wi-Fi it is on (name, access point, signal, band); the networks around it too, strongest first, on both phones since 0.0.27 (an iPhone through MobileWiFi's scan, which TrollStore's entitlement opens) |
| `bluetooth [seconds]` | Bluetooth | the Bluetooth Low Energy devices heard, strongest first: signal (dBm), identifier (an iPhone gives each its own; Android the address), name, services, maker's data |
| `nfc` | NFC tags | one tag held to the phone within a minute (an iPhone shows its sheet, Android a note): its records (links, text, data); on Android its identifier and kinds too. An iPhone needs PocketGod's TrollStore build (`app.md`) |
| `traffic [-a app] [-s seconds]` | Connections | (0.0.36) which apps talk to which servers, each app with its own: an iPhone's connections (address and port, TCP or UDP, state, bytes in and out), Android's names looked up (how often, an address or two); `-s` watches that long first (30 at most), `-a` keeps the apps whose name holds it, `-j` the phone's answer as JSON |
| `crashes [-a app] [name]` | Crash reports | the phone's crash reports, newest first (`-a`: those whose name holds it), or one's text (0.0.28; Android: once a computer has granted READ_LOGS, `app.md`, In 0.0.28) |
| `notify title [text]` | Notifications | a notification now |

The Wi-Fi's name shows only where the phone lets an app see it: on an iPhone, the TrollStore build with Location
allowed for PocketGod; on Android, with Location allowed and on (`phone_location` asks). Otherwise the line says why.

## The shell's own words

- Quotes (`'...'`, `"..."`, `/`, `$'...'` with `/n /t /x41 /u00e9` and the rest), `$?`, `$#`, `$@`, `$*`, `$1`...,
  `$$`, `$!`, `$0`, `$-`, `$RANDOM`, `$SECONDS`, `$EPOCHSECONDS`, `$LINENO`, `$FUNCNAME`, `$PIPESTATUS`,
  `$BASH_REMATCH`, `$IFS`, `$HOME`, `$PWD`, `$OLDPWD`, `$USER` (its agent's name, or you), `$PATH` (`/bin`, where
  `which` finds every command), `$TMPDIR`.
- Every `${...}` form: `${x:-w}`, `${x:=w}`, `${x:+w}`, `${x:?w}` (and without the colon), `${#x}`, `${x%p}`,
  `${x%%p}`, `${x#p}`, `${x##p}`, `${x/p/t}`, `${x//p/t}`, `${x/#p/t}`, `${x/%p/t}`, `${x:off:len}`, `${x^}`, `${x^^}`,
  `${x,}`, `${x,,}`, `${x@Q}`, `${x@U}`, `${x@L}`, `${!name}` (the variable it names), `${!prefix*}`; each on a
  list's items too (`${a[@]/#/x-}`).
- Lists and tables: `a=(x y "z w")`, `a+=(v)`, `a[3]=v`, `${a[1]}`, `${a[@]}`, `${a[*]}`, `${#a[@]}`, `${!a[@]}` (its
  keys), `${a[@]:1:2}`; `declare -A t; t[key]=v`; `"${a[@]}"` keeps each item one word.
- `$(...)` and backquotes; `$((...))`, `((...))` and `let`: integers with `+ - * / % **`, `++ --`, `= += -= *= /= %=
  <<= >>= &= |= ^=`, comparisons, `&& || !`, bit operators, `?:`, `,`, `0x1f`, `017`, `2#1010`, variables by name
  (`((n++))`), list items (`a[i]+=2`).
- `<(...)` (a command's output as a file: `diff <(sort a) <(sort b)`), here-documents (`<<END`, `<<'END'`, `<<-END`),
  here-strings (`<<< "$x"`).
- Pipes (`|`), `&&`, `||`, `;`, `!`, `&` (a job: run on its own, the line going on at once; `wait`, `jobs`, `kill`,
  `$!`), `time`; groups `{ ...; }` and `( ... )` (its folder and variables its own).
- `if`/`elif`/`else`, `case ... in p1|p2) ...;; esac` (patterns as file names: `* ? [abc]`), `for name in ...`,
  `for ((i = 0; i < n; i++))`, `while`, `until`, `select name in ...` (a numbered menu read from what comes in),
  `break n`, `continue n`.
- `[[ ... ]]`: tests without word splitting, `==` and `!=` with patterns, `=~` (a regular expression; its parts in
  `BASH_REMATCH`), `<` and `>` (text order), `-eq` and the rest, `-e -f -d -s -z -n -v`, `!`, `&&`, `||`, `( )`.
- Functions: `name() { ...; }` or `function name { ...; }`, their arguments in `$1`... and `$@`, `local` for their
  own variables, `return [n]`; 100 inside each other at most ("more than 100 functions inside each other").
- `set -e` (stop at the first command that fails), `-u` (stop at a variable that isn't set), `-x` (each command
  said before it runs, after `+ `), `-o pipefail` (a pipe fails when any part of it does); `trap '...' EXIT` (when the
  line, a script or a `( ... )` ends); `alias`; `eval`; `source` a script into this session.
- Redirections: `>`, `>>`, `<`, `2>`, `2>&1`, `>&2`, `&>`, `&>>`, `N<`, `N>`.
- Globs (`*`, `?`, `[...]`, `[!...]`, `[[:space:]]` and the other classes) in the two folders, and braces (`{a,b}`,
  `{1..5}`, `{a..e}`, `{01..10}`).

Where it differs from bash: `fmt` fills each line as far as it goes, one after the other (GNU's evens a paragraph's
lines out); `trap` runs only on EXIT (no program here gets signals); `shopt` has nothing to change; `kill` stops jobs
of this shell, there being no other programs. Everything else in `shell-cases-0-0-26` prints what bash prints.

## What it may do, and its limits

- **Writing**: only in `/Downloads`: `>`, `>>`, `tee`, `cp`, `mv`, `mkdir`, `touch`, `mktemp`, `dd of=`, `split`,
  `zip`, `unzip -d`, `tar -x`, `gzip`, `curl -o` and `wget -O` (a file of any kind, written whole or added to, through
  `write` and `put`). A function or a job is held to the same.
- **The web**: `curl`, `wget` and the name lookups make the phone's own web request (`fetch`), held to its agent's
  level for Web requests (Off refused: "Web requests: off for \<agent> on this phone (Settings > Agents > \<agent> >
  On this phone)"; Ask asks you first: "turned down on the phone (GET \<address>)", "(DNS A \<name>)", when you don't
  allow it).
- **The phone**: each phone command held to its item's level (Location; Sensors and battery; Network and Wi-Fi;
  Bluetooth; NFC tags; Notifications): Off refused before the phone hears of it ("Network and Wi-Fi: off for \<agent>
  on this phone (...)"); Ask asked once for each command that reads it, saying what ("this phone's network and
  Wi-Fi", "For 8 s", "You hold a tag to the phone").
- **Opening**: `open` held to its agent's level for Opening links and files, as `phone_open` is; an install link
  (TrollStore's) is refused: "to hand over an app, put its .ipa or .apk in /Downloads and open the file".
- **Your own session** in the Terminal asks nothing: it is you (the phone itself still asks once, as iOS and Android
  do, the first time PocketGod uses Bluetooth, steps or Location).
- **Time and steps**: a command line from agents has 100 seconds (yours 120), and 200,000 commands and loop turns
  (jobs included); then it stops, exit code 124 ("sh: stopped: out of time", or "more than 200000 steps"). `sleep`
  waits 60 seconds at most, `timeout` stops a command sooner, and `kill` stops a job at once.
- **Size**: a command reads a file whole up to 64 MB; it reads and writes the app's files 2 MB at a time; what a
  command writes is kept up to 16 MB (the rest counted and said); agents get 100 kB of it back (its start and end,
  what was left out said in between), the Terminal keeps 20,000 characters of each.
- **Output that isn't text** is described, not shown ("1465 bytes that aren't text: send them to a file in
  /Downloads instead, with > name").
- **Exit codes**: as bash's: 0 done; 1 a command's own failure; 2 a line it can't read ("a \" is never closed"); 124
  out of time; 127 a command it doesn't have ("not found (help lists the commands this shell has)"); 143 a job
  stopped by `kill`; a function's `return`, `exit n`.

## The Terminal (Settings > This phone > Terminal)

Every command line run on this phone, newest last, the 200 latest kept on the phone (`terminal`): who ran it (an
agent by its name, or you), when, the folder it ran in, the line, what it wrote (red: what it said wrong) and its exit
code when it failed. Agents' lines show as they come back. A line tapped is put back in the field, to run again or
change. At the bottom, the field, after your session's folder (`/Downloads $`, "help" in it while empty): your own
line, run with the keyboard's Go. **Clear** at the top right (and `clear`) empties the screen. In a browser rather
than the app, it says to open PocketGod's app.
