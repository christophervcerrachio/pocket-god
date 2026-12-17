#include "system.h"

/*
 * PocketGod on an iPhone. The app is the page (dist/index.html, the one the computer opens with play.cmd), shown full
 * screen in a web view. The page keeps clear of the screen's corners itself (env(safe-area-inset-*)).
 *
 * The page is opened from what came with the app, as if from the computer's address on one's tailnet (kept in the
 * app's settings, as the page gave it): there, Tailscale Serve hands requests to what the computer shares, so the
 * page's requests go to the address it says it comes from, and nothing there needs to allow another. Until the page
 * has given an address it is opened as if from a name that never resolves (.invalid), where it asks for one. Nothing
 * is fetched to open it: should the page be asked for again, as on a reload, it is opened again from what came with
 * the app.
 *
 * Built the way the author's earlier iPhone app is (an iPhone app with no Mac), with what was that app's own taken
 * out.
 *
 * How the phone is held and turned is read here, as the phone itself reads it (CoreMotion: the gyroscope, with
 * gravity), from the moment the app shows, and given to the page at each frame the screen draws: its scene answers the
 * phone from the first frame, with no tap first, as a page reading it itself would need (see "The phone's motion",
 * below). The page may also ask for a tap back (a haptic), and for this phone's files (see "The phone's files", below):
 * PocketGod's own folder (On My iPhone > PocketGod in the Files app), which agents read, and its Downloads, the one
 * place they may write here.
 *
 * The page never stays blank (see "The page's start, watched", below): it tells the app when it has started; should it
 * say nothing within 10 seconds while the app is in front, or its web process stop before it started, the app opens
 * it again in a fresh web view (a new process) without its 3D scene, kept so for this version of the app, and the
 * page says why in Settings; should even that not start, the app says so itself, and a tap tries again. Before the
 * page runs, the app tells it what it was built for (the phone and iOS named in devices.json: Info.plist's PGModel,
 * PGSystem and PGTier) as window.PG_DEVICE, and, without its 3D scene, window.PG_SAFE.
 *
 * The app keeps a start log (see "The start log", below): its own steps and the page's, timed. It stays out of sight
 * and comes up by itself, at the foot of the screen, only when a start goes wrong, with keys to open the page again,
 * without its 3D scene, or without the phone's motion (0.0.8 showed it always, while iOS 16's black screen was found
 * out: the phone's motion, given to the page at every frame from the moment it opened).
 *
 * Written in C against the Objective-C runtime: each message is sent by name through objc_msgSend, as Objective-C
 * itself sends it, and the two classes UIKit asks for are made here as the app starts.
 */

/* Where the page is opened from before the computer's address is known: a name that never resolves. */
#define NOWHERE "https://pocketgod.invalid/index.html"

/* Send a message, as the method it reaches takes it: MSG(return type, argument types...)(receiver, selector, arguments...). */
#define MSG(ret, ...) ((ret (*)(id, SEL, ##__VA_ARGS__))objc_msgSend)

static SEL sel(const char *name) { return sel_registerName(name); }
static id class(const char *name) { return (id)objc_getClass(name); }
/* A new object, as [[Class alloc] init] makes it. */
static id make(const char *name) { return MSG(id)(MSG(id)(class(name), sel("alloc")), sel("init")); }
/* A string for a message. */
static id string(const char *text) { return MSG(id, const char *)(class("NSString"), sel("stringWithUTF8String:"), text); }
static bool is(id text, const char *words) { return text && MSG(bool, id)(text, sel("isEqualToString:"), string(words)); }
static void release(id object) { MSG(void)(object, sel("release")); }
static double now(void) { return MSG(double)(class("NSDate"), sel("timeIntervalSinceReferenceDate")); }

/* The phone's own background (dark: the app is, whatever the phone is set to): behind the page while it comes, and
   wherever it doesn't reach. */
static id backdrop(void) { return MSG(id)(class("UIColor"), sel("systemBackgroundColor")); }
/* The app's settings, where the computer's address is kept. */
static id defaults(void) { return MSG(id)(class("NSUserDefaults"), sel("standardUserDefaults")); }
/* A https address with a host, or nothing. */
static id https(id text) {
  id url = text ? MSG(id, id)(class("NSURL"), sel("URLWithString:"), text) : 0;
  return url && is(MSG(id)(url, sel("scheme")), "https") && MSG(id)(url, sel("host")) ? url : 0;
}

/* The page as it came with the app, kept while the app runs; the window, and the web view in it. */
static id page_;
static id window_;
static id web_;
/* The scene's delegate (the one object the app's timers and taps go to); whether the page has said it started, or
   shown its own notice; whether its 3D scene is off (safe mode); whether the app is in front; the app's own notice. */
static id delegate_;
static bool started_, failed_, safe_, front_;
static id notice_;
static void arm(void);
/* Set from the moment the page is opened here until it is under way: then, and only then, is its address let through. */
static bool opening_;
/* The host the page is opened as. */
static id host_;

/* -- The start log ------------------------------------------------------------------------------------------------- */

/*
 * What happened as the app started, kept from the start, and shown at the foot of the screen only when the start goes
 * wrong (reveal: no word from the page in 10 seconds, its web process stopped before it started, its own notice or
 * the app's): the app's own steps and the page's ({log: "..."}), each with the seconds since the app started. Its first line says how long it has been, and how long since the page last
 * said it was alive ({beat}, each second); a tap on it folds the log away or opens it again. Three keys: open the page
 * again (a fresh web view), its 3D scene off or on, the phone's motion off or on. The log's text can be selected and
 * copied.
 */
static double t0_;
static id logLines_;
static id panel_, header_, text_, againKey_, sceneKey_, motionKey_;
static bool folded_, motionOn_ = true;
static double beatAt_ = -1;
static long motionSent_;
static char *number(char *s, double v, int places);
static id join(id a, id b);
typedef struct {
  unsigned long location, length;
} Span;
/* UIEdgeInsets. */
typedef struct {
  double top, left, bottom, right;
} Insets;
static id numberText(double v, int places) {
  char t[40];
  char *e = number(t, v, places);
  *e = 0;
  return string(t);
}
static void redraw(void) {
  if (!text_ || !logLines_) return;
  id all = MSG(id, id)(logLines_, sel("componentsJoinedByString:"), string("\n"));
  MSG(void, id)(text_, sel("setText:"), all);
  unsigned long n = MSG(unsigned long)(all, sel("length"));
  if (n) MSG(void, Span)(text_, sel("scrollRangeToVisible:"), (Span){n - 1, 1});
}
/* A line in the log. */
static void say(id what) {
  if (!logLines_) logLines_ = MSG(id)(MSG(id)(class("NSMutableArray"), sel("alloc")), sel("init"));
  id line = join(join(numberText(now() - t0_, 1), string(" s  ")), what ? what : string("?"));
  MSG(void, id)(logLines_, sel("addObject:"), line);
  while (MSG(unsigned long)(logLines_, sel("count")) > 150) MSG(void, unsigned long)(logLines_, sel("removeObjectAtIndex:"), 0);
  redraw();
}
static void sayC(const char *what) { say(string(what)); }
static id monospaced(double size, double weight) {
  return MSG(id, double, double)(class("UIFont"), sel("monospacedSystemFontOfSize:weight:"), size, weight);
}
static id white(double w, double alpha) { return MSG(id, double, double)(class("UIColor"), sel("colorWithWhite:alpha:"), w, alpha); }
static id key(const char *action) {
  id b = MSG(id, long)(class("UIButton"), sel("buttonWithType:"), 1 /* UIButtonTypeSystem */);
  MSG(void, id, SEL, unsigned long)(b, sel("addTarget:action:forControlEvents:"), delegate_, sel(action), 64 /* UIControlEventTouchUpInside */);
  MSG(void, id)(MSG(id)(b, sel("titleLabel")), sel("setFont:"), monospaced(12, 0.23));
  MSG(void, id)(panel_, sel("addSubview:"), b);
  return b;
}
static void title(id b, const char *text) { MSG(void, id, unsigned long)(b, sel("setTitle:forState:"), string(text), 0); }
static void keys(void) {
  if (!panel_) return;
  title(againKey_, "Open again");
  title(sceneKey_, safe_ ? "3D: off" : "3D: on");
  title(motionKey_, motionOn_ ? "Motion: on" : "Motion: off");
}
/* Across the foot of the screen, above the home indicator: its first line alone (folded), or the log and its keys. */
static void place(void) {
  if (!panel_ || !window_) return;
  Rect b = MSG(Rect)(window_, sel("bounds"));
  Insets safe = MSG(Insets)(window_, sel("safeAreaInsets"));
  double w = b.width - 16, h = folded_ ? 34 : b.height * 0.4;
  if (!folded_ && h > 340) h = 340;
  MSG(void, Rect)(panel_, sel("setFrame:"), (Rect){8, b.height - safe.bottom - h - 4, w, h});
  MSG(void, Rect)(header_, sel("setFrame:"), (Rect){12, 6, w - 24, 22});
  double k = (w - 24) / 3;
  MSG(void, Rect)(againKey_, sel("setFrame:"), (Rect){12, 32, k - 4, 30});
  MSG(void, Rect)(sceneKey_, sel("setFrame:"), (Rect){12 + k, 32, k - 4, 30});
  MSG(void, Rect)(motionKey_, sel("setFrame:"), (Rect){12 + 2 * k, 32, k - 4, 30});
  MSG(void, Rect)(text_, sel("setFrame:"), (Rect){4, 64, w - 8, h > 68 ? h - 68 : 0});
  MSG(void, bool)(againKey_, sel("setHidden:"), folded_);
  MSG(void, bool)(sceneKey_, sel("setHidden:"), folded_);
  MSG(void, bool)(motionKey_, sel("setHidden:"), folded_);
  MSG(void, bool)(text_, sel("setHidden:"), folded_);
}
static void makePanel(void) {
  if (panel_ || !window_ || !delegate_) return;
  panel_ = MSG(id, Rect)(MSG(id)(class("UIView"), sel("alloc")), sel("initWithFrame:"), (Rect){0, 0, 100, 100});
  MSG(void, id)(panel_, sel("setBackgroundColor:"), white(0.04, 0.84));
  MSG(void, double)(MSG(id)(panel_, sel("layer")), sel("setCornerRadius:"), 12.0);
  MSG(void, bool)(panel_, sel("setClipsToBounds:"), true);
  header_ = MSG(id, Rect)(MSG(id)(class("UILabel"), sel("alloc")), sel("initWithFrame:"), (Rect){0, 0, 10, 10});
  MSG(void, id)(header_, sel("setFont:"), monospaced(12, 0.23));
  MSG(void, id)(header_, sel("setTextColor:"), white(1, 0.95));
  MSG(void, bool)(header_, sel("setUserInteractionEnabled:"), true);
  id tap = MSG(id, id, SEL)(MSG(id)(class("UITapGestureRecognizer"), sel("alloc")), sel("initWithTarget:action:"), delegate_, sel("fold"));
  MSG(void, id)(header_, sel("addGestureRecognizer:"), tap);
  release(tap);
  MSG(void, id)(panel_, sel("addSubview:"), header_);
  againKey_ = key("again");
  sceneKey_ = key("toggleScene");
  motionKey_ = key("toggleMotion");
  text_ = MSG(id, Rect)(MSG(id)(class("UITextView"), sel("alloc")), sel("initWithFrame:"), (Rect){0, 0, 10, 10});
  MSG(void, bool)(text_, sel("setEditable:"), false);
  MSG(void, bool)(text_, sel("setSelectable:"), true);
  MSG(void, id)(text_, sel("setBackgroundColor:"), MSG(id)(class("UIColor"), sel("clearColor")));
  MSG(void, id)(text_, sel("setTextColor:"), white(1, 0.9));
  MSG(void, id)(text_, sel("setFont:"), monospaced(11, 0));
  MSG(void, id)(panel_, sel("addSubview:"), text_);
  MSG(void, bool)(panel_, sel("setHidden:"), true);
  MSG(void, id)(window_, sel("addSubview:"), panel_);
  keys();
  place();
  redraw();
}
/* The log, brought into sight (once; it stays): the start went wrong. */
static bool shown_;
static void reveal(void) {
  if (!panel_) makePanel();
  if (!panel_ || shown_) return;
  shown_ = true;
  MSG(void, bool)(panel_, sel("setHidden:"), false);
  MSG(void, id)(window_, sel("bringSubviewToFront:"), panel_);
  MSG(id, double, id, SEL, id, bool)(class("NSTimer"), sel("scheduledTimerWithTimeInterval:target:selector:userInfo:repeats:"), 0.5, delegate_, sel("tick"), (id)0, true);
  keys();
  place();
  redraw();
}
/* Each half second: the first line again (the time, the page's last word), the keys, the place. */
static void tick(id self, SEL cmd) {
  (void)self, (void)cmd;
  if (!header_) return;
  id h = join(join(string("Start log  "), numberText(now() - t0_, 1)), string(" s  page "));
  if (beatAt_ < 0) h = join(h, string("silent"));
  else h = join(join(join(h, string("alive ")), numberText(now() - beatAt_, 1)), string(" s ago"));
  if (started_) h = join(h, string(", started"));
  if (motionSent_) h = join(join(h, string("  motion ")), numberText((double)motionSent_, 0));
  h = join(h, string(folded_ ? "  (tap: open)" : "  (tap: fold)"));
  MSG(void, id)(header_, sel("setText:"), h);
  keys();
  place();
}

static void forgetOldFolders(void);           /* (the phone's files: below) */

/* UIApplicationDelegate application:didFinishLaunchingWithOptions: — the page, read from the app. */
static bool launched(id self, SEL cmd, id application, id options) {
  (void)self, (void)cmd, (void)application, (void)options;
  id path = MSG(id, id, id)(MSG(id)(class("NSBundle"), sel("mainBundle")), sel("pathForResource:ofType:"), string("index"), string("html"));
  page_ = MSG(id, id)(MSG(id)(class("NSData"), sel("alloc")), sel("initWithContentsOfFile:"), path);
  if (!page_) sayC("the page isn't in the app (index.html)");
  else say(join(join(string("app launched; the page in it: "), numberText(MSG(unsigned long)(page_, sel("length")) / 1024.0, 0)), string(" kB")));
  forgetOldFolders();
  return true;
}

/* UIApplicationDelegate applicationDidReceiveMemoryWarning: */
static void lowMemory(id self, SEL cmd, id application) {
  (void)self, (void)cmd, (void)application;
  sayC("memory warning");
}

/* Open the page, as if from the computer's address: https://<computer>/index.html, or NOWHERE until it is known. */
static void open(void) {
  id saved = MSG(id, id)(defaults(), sel("stringForKey:"), string("address"));
  id address = saved ? https(MSG(id, id)(saved, sel("stringByAppendingString:"), string("/index.html"))) : 0;
  if (!address) address = MSG(id, id)(class("NSURL"), sel("URLWithString:"), string(NOWHERE));
  if (host_) release(host_);
  host_ = MSG(id)(MSG(id)(address, sel("host")), sel("copy"));
  opening_ = true;
  started_ = failed_ = false;
  beatAt_ = -1;
  say(join(join(string("opening the page as "), host_), string(safe_ ? ", 3D scene off" : "")));
  MSG(id, id, id, id, id)(web_, sel("loadData:MIMEType:characterEncodingName:baseURL:"), page_, string("text/html"), string("utf-8"), address);
  arm();
}

/* A tap the phone gives back, by its name: light, medium, heavy, soft, rigid (a knock), select (a click), success,
   warning, error (a pattern). Each kind's generator is made once, the first time it is asked for. */
static id knocks_[5];
static id clicks_;
static id patterns_;
static void haptic(id kind) {
  if (is(kind, "select")) {
    if (!clicks_) clicks_ = make("UISelectionFeedbackGenerator");
    MSG(void)(clicks_, sel("selectionChanged"));
    return;
  }
  long pattern = is(kind, "success") ? 0 : is(kind, "warning") ? 1 : is(kind, "error") ? 2 : -1;
  if (pattern >= 0) {
    if (!patterns_) patterns_ = make("UINotificationFeedbackGenerator");
    MSG(void, long)(patterns_, sel("notificationOccurred:"), pattern);
    return;
  }
  long style = is(kind, "light") ? 0 : is(kind, "medium") ? 1 : is(kind, "heavy") ? 2 : is(kind, "soft") ? 3 : is(kind, "rigid") ? 4 : -1;
  if (style < 0) return;
  if (!knocks_[style]) knocks_[style] = MSG(id, long)(MSG(id)(class("UIImpactFeedbackGenerator"), sel("alloc")), sel("initWithStyle:"), style);
  MSG(void)(knocks_[style], sel("impactOccurred"));
}

static void filesAsked(id self, id ask);      /* (the phone's files: below) */
static void begun(void);

/*
 * Whether this phone's Tailscale is on ({net: true}, asked when the computer can't be reached): a tunnel (utun) with
 * one of Tailscale's addresses (IPv4 100.64.0.0/10, IPv6 fd7a:115c:a1e0::/48), told to the page as
 * pgNet({tailscale: true | false}), so its advice names the side that is off. A cellular network's shared 100.64
 * addresses are on its own interface, never a tunnel.
 */
static bool tailscaleOn(void) {
  struct ifaddrs *list = 0;
  bool on = false;
  if (getifaddrs(&list) != 0) return false;
  for (struct ifaddrs *i = list; i && !on; i = i->ifa_next) {
    const char *n = i->ifa_name;
    const uint8_t *a = (const uint8_t *)i->ifa_addr;
    if (!a || !n || !(i->ifa_flags & 0x1) || n[0] != 'u' || n[1] != 't' || n[2] != 'u' || n[3] != 'n') continue;
    if (a[1] == 2) on = a[4] == 100 && (a[5] & 0xC0) == 0x40;
    else if (a[1] == 30) on = a[8] == 0xfd && a[9] == 0x7a && a[10] == 0x11 && a[11] == 0x5c && a[12] == 0xa1 && a[13] == 0xe0;
  }
  freeifaddrs(list);
  return on;
}
static void net(void) {
  if (!web_) return;
  id js = string(tailscaleOn() ? "window.pgNet&&pgNet({tailscale:true})" : "window.pgNet&&pgNet({tailscale:false})");
  MSG(void, id, id)(web_, sel("evaluateJavaScript:completionHandler:"), js, (id)0);
}

/*
 * A pairing link, from the code PocketGod's window on the computer shows, scanned with the phone's own camera:
 * pocketgod://pair?a=<computer>&c=<code>. The computer's address is kept (as if typed), the page opened again there,
 * and, once it has started, given the code (pgPair) to trade for the phone key: once, within its 10 minutes.
 */
static id pair_;
static bool codeOk(id code) {
  const char *c = code ? MSG(const char *)(code, sel("UTF8String")) : 0;
  int n = 0;
  if (!c) return false;
  for (; c[n]; n++) if (!((c[n] >= 'a' && c[n] <= 'z') || (c[n] >= '0' && c[n] <= '9') || c[n] == '-')) return false;
  return n >= 6 && n <= 32;
}
static bool takeLink(id url) {
  if (!url || !is(MSG(id)(url, sel("scheme")), "pocketgod") || !is(MSG(id)(url, sel("host")), "pair")) return false;
  id parts = MSG(id, id, bool)(class("NSURLComponents"), sel("componentsWithURL:resolvingAgainstBaseURL:"), url, false);
  id items = parts ? MSG(id)(parts, sel("queryItems")) : 0;
  unsigned long n = items ? MSG(unsigned long)(items, sel("count")) : 0;
  id a = 0, c = 0;
  for (unsigned long i = 0; i < n; i++) {
    id item = MSG(id, unsigned long)(items, sel("objectAtIndex:"), i);
    if (is(MSG(id)(item, sel("name")), "a")) a = MSG(id)(item, sel("value"));
    if (is(MSG(id)(item, sel("name")), "c")) c = MSG(id)(item, sel("value"));
  }
  id address = a ? join(string("https://"), a) : 0;
  if (!address || !https(address) || !codeOk(c)) return false;
  MSG(void, id, id)(defaults(), sel("setObject:forKey:"), address, string("address"));
  if (pair_) release(pair_);
  pair_ = MSG(id)(c, sel("copy"));
  sayC("a pairing code came: opening the page there");
  return true;
}
/* The URL of the first of a set of UIOpenURLContexts, or 0. */
static id firstLink(id contexts) {
  id one = contexts ? MSG(id)(contexts, sel("anyObject")) : 0;
  return one ? MSG(id)(one, sel("URL")) : 0;
}
/* UISceneDelegate scene:openURLContexts: — a pairing link while the app runs. */
static void linked(id self, SEL cmd, id scene, id contexts) {
  (void)self, (void)cmd, (void)scene;
  if (takeLink(firstLink(contexts))) open();
}
static void gave(void);
static void safety(bool on);
static void saveMotion(bool on);
static bool yesFor(id body, const char *key, bool *value) {
  id v = MSG(id, id)(body, sel("objectForKey:"), string(key));
  if (!v || !MSG(bool, id)(v, sel("isKindOfClass:"), class("NSNumber"))) return false;
  *value = MSG(bool)(v, sel("boolValue"));
  return true;
}

/*
 * WKScriptMessageHandler userContentController:didReceiveScriptMessage: — the page gives the computer's address
 * (https://<computer>, typed the first time it opens, or in its Settings): kept, and the page opened again as if
 * from there. Or it asks for a haptic: {haptic: "<kind>"}; or says it has started ({started: true}) or is showing its
 * own notice that it couldn't ({failed: true}); or asks for its 3D scene off or back on ({safe: true | false}); or
 * tells its power saving switch ({saving: true | false}: the phone's motion, below). Anything else is let be.
 */
static void told(id self, SEL cmd, id controller, id message) {
  (void)self, (void)cmd, (void)controller;
  id body = MSG(id)(message, sel("body"));
  if (body && MSG(bool, id)(body, sel("isKindOfClass:"), class("NSDictionary"))) {
    id kind = MSG(id, id)(body, sel("objectForKey:"), string("haptic"));
    if (kind && MSG(bool, id)(kind, sel("isKindOfClass:"), class("NSString"))) haptic(kind);
    id files = MSG(id, id)(body, sel("objectForKey:"), string("files"));
    if (files && MSG(bool, id)(files, sel("isKindOfClass:"), class("NSDictionary"))) filesAsked(self, files);
    id line = MSG(id, id)(body, sel("objectForKey:"), string("log"));
    if (line && MSG(bool, id)(line, sel("isKindOfClass:"), class("NSString"))) say(join(string("page: "), line));
    if (MSG(id, id)(body, sel("objectForKey:"), string("beat"))) beatAt_ = now();
    if (MSG(id, id)(body, sel("objectForKey:"), string("net"))) net();
    bool v;
    if (yesFor(body, "started", &v) && v) begun();
    if (yesFor(body, "failed", &v) && v) gave();
    if (yesFor(body, "safe", &v)) safety(v);
    if (yesFor(body, "saving", &v)) saveMotion(v);
    return;
  }
  if (!body || !MSG(bool, id)(body, sel("isKindOfClass:"), class("NSString")) || !https(body)) return;
  MSG(void, id, id)(defaults(), sel("setObject:forKey:"), body, string("address"));
  open();
}

/* -- The phone's motion -------------------------------------------------------------------------------------------- */

/*
 * A page can read how the phone moves only after a tap (DeviceMotionEvent.requestPermission wants one), so its scene
 * would stay still until then. Read here instead, it is there from the start: CoreMotion's attitude (where the phone
 * points, from its gyroscope, held to gravity, its heading kept from wandering by the compass where it can), gravity,
 * and how fast the phone is turning (the gyroscope's rate, its drift taken out), at each frame the screen draws
 * (CADisplayLink), given to the page as
 *
 *   pgMotion(x, y, z, w, gx, gy, gz, rx, ry, rz, start)
 *
 * x..w the attitude as a quaternion, gx..gz gravity in the phone's own axes (in g), rx..rz the turning about the
 * phone's own axes (x across its screen, y up it, z out of it; radians a second), start how many times reading has
 * begun (each time is a new "straight ahead": CoreMotion's heading starts again from wherever the phone points). Read
 * while the app is in front; not while it is away.
 */

/* CMQuaternion, and CMAcceleration and CMRotationRate (three doubles each), as CoreMotion returns them (in registers,
   on 64-bit ARM). */
typedef struct {
  double x, y, z, w;
} Quaternion;
typedef struct {
  double x, y, z;
} Triple;

static id motion_;
static id frames_;
static double given_ = -1;
static int starts_;

/*
 * Power saving (the page's switch, {saving: true | false}, told as the page starts and at each change: 0.0.24). While
 * it is on, a reading goes to the page only once gravity has moved by STIR (in g: about that many radians) from the
 * last one it got, so the hand's tremor costs nothing; and once none has gone for SETTLE seconds the app rests: the
 * screen's frames are no longer watched (the display link paused) and CoreMotion is read LOOK times a second, by a
 * timer, until the phone moves again. (Before, every new reading went to the page at each frame, sixty a second.)
 */
#define STIR 0.01
#define SETTLE 1.0
#define LOOK 10.0
static bool saving_, resting_;
static Triple sent_;
static int sentStarts_ = -1;
static double movedAt_;
static id restTimer_;

/* (From here to "still: end", nothing but arithmetic: tried on its own by the project's checks.) */
/* How far gravity is from where it was in the reading the page last got: the squared distance between the two. */
static double stirred(Triple g) {
  double x = g.x - sent_.x, y = g.y - sent_.y, z = g.z - sent_.z;
  return x * x + y * y + z * z;
}
/* What a new reading (gravity g, of the starts-th time reading began, at t seconds) calls for: given to the page
   (GIVE, and kept as the last it got), held back with the phone still (HOLD), or held back and the app to rest (REST). */
enum { GIVE, HOLD, REST };
static int still(Triple g, int starts, double t) {
  if (saving_ && starts == sentStarts_ && stirred(g) < STIR * STIR) return t - movedAt_ > SETTLE ? REST : HOLD;
  sent_ = g;
  sentStarts_ = starts;
  movedAt_ = t;
  return GIVE;
}
/* At rest, whether to come out of it: the phone moved, reading began again, or saving ended. */
static bool stirredUp(Triple g, int starts) { return !saving_ || starts != sentStarts_ || stirred(g) >= STIR * STIR; }
/* (still: end) */

/* At rest: the frames no longer watched, CoreMotion read LOOK times a second (glance) until the phone moves. */
static void rest(id self) {
  if (resting_ || !frames_ || !motion_) return;
  resting_ = true;
  MSG(void, bool)(frames_, sel("setPaused:"), true);
  MSG(void, double)(motion_, sel("setDeviceMotionUpdateInterval:"), 1.0 / LOOK);
  restTimer_ = MSG(id, double, id, SEL, id, bool)(class("NSTimer"), sel("scheduledTimerWithTimeInterval:target:selector:userInfo:repeats:"),
                                                   1.0 / LOOK, self, sel("glance"), (id)0, true);
  MSG(id)(restTimer_, sel("retain"));
}
/* Out of rest: the timer stopped, CoreMotion read at the screen's rate, the frames watched again. */
static void wake(void) {
  if (!resting_) return;
  resting_ = false;
  if (restTimer_) {
    MSG(void)(restTimer_, sel("invalidate"));
    release(restTimer_);
    restTimer_ = 0;
  }
  if (motion_) MSG(void, double)(motion_, sel("setDeviceMotionUpdateInterval:"), 1.0 / 60);
  movedAt_ = now();
  if (frames_) MSG(void, bool)(frames_, sel("setPaused:"), false);
}
/* The timer, at rest: has the phone moved (or reading begun again, or saving ended)? Then out of rest. */
static void glance(id self, SEL cmd) {
  (void)self, (void)cmd;
  id reading = motion_ ? MSG(id)(motion_, sel("deviceMotion")) : 0;
  if (!reading) return;
  if (stirredUp(MSG(Triple)(reading, sel("gravity")), starts_)) wake();
}
/* The page's switch: on, readings only as the phone moves; off, each one, as before. */
static void saveMotion(bool on) {
  if (on == saving_) return;
  saving_ = on;
  sayC(on ? "power saving on: motion given as the phone moves" : "power saving off: motion given each frame");
  if (!on) wake();
}

/* A number, written at s with `places` decimals; where it ends. (No C library here: written out by hand.) */
static char *number(char *s, double v, int places) {
  if (v != v) v = 0;
  if (v < 0) *s++ = '-', v = -v;
  if (v > 1e9) v = 1e9;
  unsigned long long scale = 1;
  for (int i = 0; i < places; i++) scale *= 10;
  unsigned long long n = (unsigned long long)(v * (double)scale + 0.5), whole = n / scale, part = n % scale;
  char digits[24];
  int k = 0;
  do digits[k++] = (char)('0' + whole % 10), whole /= 10; while (whole);
  while (k) *s++ = digits[--k];
  if (places) {
    *s++ = '.';
    for (int i = places - 1; i >= 0; i--) digits[i] = (char)('0' + part % 10), part /= 10;
    for (int i = 0; i < places; i++) *s++ = digits[i];
  }
  return s;
}

/* CADisplayLink's target, at each frame the screen draws: the newest reading, if it is new, to the page (with power
   saving on, only if the phone has moved; still for SETTLE seconds, the app rests). */
static void frame(id self, SEL cmd, id link) {
  (void)cmd, (void)link;
  if (!motion_ || !web_) return;
  id reading = MSG(id)(motion_, sel("deviceMotion"));
  if (!reading) return;
  double at = MSG(double)(reading, sel("timestamp"));
  if (at == given_) return;
  given_ = at;
  Quaternion q = MSG(Quaternion)(MSG(id)(reading, sel("attitude")), sel("quaternion"));
  Triple g = MSG(Triple)(reading, sel("gravity"));
  Triple r = MSG(Triple)(reading, sel("rotationRate"));
  int k = still(g, starts_, now());
  if (k != GIVE) {
    if (k == REST) rest(self);
    return;
  }
  char js[320];
  char *s = js;
  for (const char *head = "window.pgMotion&&pgMotion("; *head;) *s++ = *head++;
  double values[10] = {q.x, q.y, q.z, q.w, g.x, g.y, g.z, r.x, r.y, r.z};
  for (int i = 0; i < 10; i++) s = number(s, values[i], 6), *s++ = ',';
  s = number(s, starts_, 0);
  *s++ = ')', *s = 0;
  MSG(void, id, id)(web_, sel("evaluateJavaScript:completionHandler:"), string(js), (id)0);
  motionSent_++;
}

/* Reading, from now: as the app shows, and each time it comes back. The heading kept by the compass where it can. */
static void moving(id self) {
  id reader = (id)&OBJC_CLASS_$_CMMotionManager;
  if (!motion_) {
    motion_ = MSG(id)(MSG(id)(reader, sel("alloc")), sel("init"));
    MSG(void, double)(motion_, sel("setDeviceMotionUpdateInterval:"), 1.0 / 60);
  }
  if (!MSG(bool)(motion_, sel("isDeviceMotionAvailable"))) { sayC("motion: none on this phone"); return; }
  if (!MSG(bool)(motion_, sel("isDeviceMotionActive"))) {
    sayC("motion: reading the gyroscope, given to the page each frame");
    unsigned long kinds = MSG(unsigned long)(reader, sel("availableAttitudeReferenceFrames"));
    MSG(void, unsigned long)(motion_, sel("startDeviceMotionUpdatesUsingReferenceFrame:"),
                             kinds & 2 ? 2 /* XArbitraryCorrectedZVertical */ : 1 /* XArbitraryZVertical */);
    starts_++;
  }
  if (!frames_) {
    frames_ = MSG(id, id, SEL)(class("CADisplayLink"), sel("displayLinkWithTarget:selector:"), self, sel("frame:"));
    MSG(id)(frames_, sel("retain"));
    MSG(void, id, id)(frames_, sel("addToRunLoop:forMode:"), MSG(id)(class("NSRunLoop"), sel("mainRunLoop")), string("kCFRunLoopCommonModes"));
  }
  MSG(void, bool)(frames_, sel("setPaused:"), false);
}

/* UISceneDelegate sceneWillEnterForeground: — the app comes to the front (as it opens, too): motion read. */
static void front(id self, SEL cmd, id scene) {
  (void)cmd, (void)scene;
  front_ = true;
  sayC("in front");
  if (started_ && motionOn_) moving(self);
  arm();
}

/* UISceneDelegate sceneDidEnterBackground: — the app went away: nothing read until it is back. */
static void away(id self, SEL cmd, id scene) {
  (void)self, (void)cmd, (void)scene;
  front_ = false;
  sayC("away");
  arm();
  wake();
  if (frames_) MSG(void, bool)(frames_, sel("setPaused:"), true);
  if (motion_) MSG(void)(motion_, sel("stopDeviceMotionUpdates"));
}

/* UIWindowSceneDelegate scene:willConnectToSession:options: — the screen: a window holding the web view, the page in it. */
/* The app's version (CFBundleVersion), and a string Info.plist gives (or nothing). */
static id info(const char *key) {
  id v = MSG(id, id)(MSG(id)(class("NSBundle"), sel("mainBundle")), sel("objectForInfoDictionaryKey:"), string(key));
  return v && MSG(bool, id)(v, sel("isKindOfClass:"), class("NSString")) ? v : 0;
}
static id join(id a, id b) { return MSG(id, id)(a, sel("stringByAppendingString:"), b ? b : string("")); }

/* What the page is told before it runs: what the app was built for (devices.json, at the build: plain words only), and
   whether its 3D scene is off. */
static id foreword(void) {
  id js = string("window.PG_DEVICE={model:\"");
  js = join(join(js, info("PGModel")), string("\",system:\""));
  js = join(join(js, info("PGSystem")), string("\",tier:\""));
  js = join(join(js, info("PGTier")), string("\"};"));
  if (safe_) js = join(js, string("window.PG_SAFE=\"no-scene\";"));
  return js;
}

/* A web view for the page, in a process of its own (a fresh one each time: one that stopped or stuck stays behind),
   told what it was built for before the page runs, and taking the page's messages. */
static id webView(id self, Rect frame) {
  id configuration = make("WKWebViewConfiguration");
  id pool = make("WKProcessPool");
  MSG(void, id)(configuration, sel("setProcessPool:"), pool);
  release(pool);
  id content = MSG(id)(configuration, sel("userContentController"));
  /* The page's way to give the computer's address: window.webkit.messageHandlers.pocketgod.postMessage(address). */
  MSG(void, id, id)(content, sel("addScriptMessageHandler:name:"), self, string("pocketgod"));
  id script = MSG(id, id, long, bool)(MSG(id)(class("WKUserScript"), sel("alloc")), sel("initWithSource:injectionTime:forMainFrameOnly:"),
                                     foreword(), 0 /* WKUserScriptInjectionTimeAtDocumentStart */, true);
  MSG(void, id)(content, sel("addUserScript:"), script);
  release(script);
  id web = MSG(id, Rect, id)(MSG(id)((id)&OBJC_CLASS_$_WKWebView, sel("alloc")), sel("initWithFrame:configuration:"), frame, configuration);
  release(configuration);
  MSG(void, bool)(web, sel("setOpaque:"), false);
  MSG(void, id)(web, sel("setBackgroundColor:"), backdrop());
  id scroll = MSG(id)(web, sel("scrollView"));
  MSG(void, id)(scroll, sel("setBackgroundColor:"), backdrop());
  /* The page reaches the screen's edges and keeps clear of its corners itself: nothing is inset for it, and it doesn't spring. */
  MSG(void, long)(scroll, sel("setContentInsetAdjustmentBehavior:"), 2 /* UIScrollViewContentInsetAdjustmentNever */);
  MSG(void, bool)(scroll, sel("setBounces:"), false);
  MSG(void, id)(web, sel("setNavigationDelegate:"), self);
  MSG(void, id)(web, sel("setUIDelegate:"), self);
  return web;
}

static void connected(id self, SEL cmd, id scene, id session, id options) {
  (void)cmd, (void)session, (void)options;
  delegate_ = self;
  front_ = true;
  /* Its 3D scene off, if this version of the app turned it off before (safety, below). */
  id kept = MSG(id, id)(defaults(), sel("stringForKey:"), string("safe"));
  id ours = info("CFBundleVersion");
  safe_ = kept && ours && MSG(bool, id)(kept, sel("isEqualToString:"), ours);
  Rect frame = MSG(Rect)(MSG(id)(scene, sel("coordinateSpace")), sel("bounds"));
  id device = MSG(id)(class("UIDevice"), sel("currentDevice"));
  say(join(join(join(join(join(join(string("screen "), numberText(frame.width, 0)), string(" x ")), numberText(frame.height, 0)),
               string(" points, iOS ")), MSG(id)(device, sel("systemVersion"))), join(string(", app "), info("CFBundleVersion"))));
  id web = webView(self, frame);
  id holder = MSG(id, Rect)(MSG(id)(class("UIView"), sel("alloc")), sel("initWithFrame:"), frame);
  MSG(void, id)(holder, sel("setBackgroundColor:"), backdrop());
  MSG(void, unsigned long)(web, sel("setAutoresizingMask:"), 18 /* flexible width and height */);
  MSG(void, id)(holder, sel("addSubview:"), web);
  id controller = make("UIViewController");
  MSG(void, id)(controller, sel("setView:"), holder);
  release(holder);
  id window = MSG(id, id)(MSG(id)(class("UIWindow"), sel("alloc")), sel("initWithWindowScene:"), scene);
  MSG(void, long)(window, sel("setOverrideUserInterfaceStyle:"), 2);    /* (dark, always: the scene is by night, and the
                                                                            status bar's words light over it) */
  MSG(void, id)(window, sel("setBackgroundColor:"), backdrop());
  MSG(void, id)(window, sel("setRootViewController:"), controller);
  MSG(void)(window, sel("makeKeyAndVisible"));
  /* The window holds the rest. One made for the screen before, which the phone let go of while the app was away, goes. */
  release(web);
  release(controller);
  if (window_) release(window_);
  window_ = window;
  web_ = web;
  sayC("window shown, web view in it");
  makePanel();
  takeLink(firstLink(options ? MSG(id)(options, sel("URLContexts")) : 0));
  open();
}

/* UIWindowSceneDelegate window. */
static id windowOf(id self, SEL cmd) {
  (void)self, (void)cmd;
  return window_;
}

/* A block, as the runtime lays one out: what it does is at `invoke`, which is given the block first. */
struct block {
  void *isa;
  int32_t flags;
  int32_t reserved;
  void (*invoke)(struct block *self, long policy);
};

/*
 * WKNavigationDelegate webView:decidePolicyForNavigationAction:decisionHandler: — the page opens in the web view, as
 * it is opened here; asked for again otherwise, as on a reload, it is opened here again, a moment later. Anything
 * else (a link in an answer) goes to the app the phone has for it: Safari.
 */
static void decide(id self, SEL cmd, id webView, id action, struct block *decided) {
  (void)cmd, (void)webView;
  id url = MSG(id)(MSG(id)(action, sel("request")), sel("URL"));
  id scheme = MSG(id)(url, sel("scheme"));
  id host = MSG(id)(url, sel("host"));
  bool page = host && host_ && MSG(bool, id)(host, sel("isEqualToString:"), host_);
  bool here = page ? opening_ : is(scheme, "about") || is(scheme, "blob") || is(scheme, "data");
  /* Let through once: asked for again before it is under way, it is opened afresh. */
  if (page) opening_ = false;
  if (page) say(join(string(here ? "page asked for: let through " : "page asked for again: opened afresh "), host));
  else if (!here) say(join(string("a link, to Safari: "), host ? host : scheme));
  if (page && !here) MSG(void, SEL, id, double)(self, sel("performSelector:withObject:afterDelay:"), sel("reopen"), (id)0, 0.0);
  else if (!here && url) MSG(void, id, id, id)(MSG(id)(class("UIApplication"), sel("sharedApplication")), sel("openURL:options:completionHandler:"), url, MSG(id)(class("NSDictionary"), sel("dictionary")), (id)0);
  decided->invoke(decided, here ? 1 /* WKNavigationActionPolicyAllow */ : 0 /* Cancel */);
}

/*
 * WKUIDelegate webView:requestDeviceOrientationAndMotionPermissionForOrigin:initiatedByFrame:decisionHandler: — the page
 * may read how the phone is held itself too (where it is opened in Safari, it does): granted to the page's own
 * address, to no other.
 */
static void motion(id self, SEL cmd, id webView, id origin, id frame, struct block *decided) {
  (void)self, (void)cmd, (void)webView, (void)frame;
  id host = MSG(id)(origin, sel("host"));
  bool ours = host && host_ && MSG(bool, id)(host, sel("isEqualToString:"), host_);
  decided->invoke(decided, ours ? 1 /* WKPermissionDecisionGrant */ : 2 /* WKPermissionDecisionDeny */);
}

/* WKNavigationDelegate webView:didCommitNavigation: — the page is under way, whether or not the web view asked first. */
static void committed(id self, SEL cmd, id webView, id navigation) {
  (void)self, (void)cmd, (void)webView, (void)navigation;
  opening_ = false;
  sayC("page under way (committed)");
}
/* WKNavigationDelegate: the page begun, loaded, or not loaded. */
static void loading(id self, SEL cmd, id webView, id navigation) {
  (void)self, (void)cmd, (void)webView, (void)navigation;
  sayC("page loading");
}
static void loaded(id self, SEL cmd, id webView, id navigation) {
  (void)self, (void)cmd, (void)webView, (void)navigation;
  sayC("page loaded");
}
static void unloaded(id self, SEL cmd, id webView, id navigation, id error) {
  (void)self, (void)cmd, (void)webView, (void)navigation;
  say(join(string("page didn't load: "), error ? MSG(id)(error, sel("localizedDescription")) : string("no reason given")));
}

/* The page asked for again, opened here again. */
static void reopen(id self, SEL cmd) {
  (void)self, (void)cmd;
  open();
}

/* When the page was last stopped (stopped, below): never, to begin with. */
static double stoppedAt_ = -1e9;

static void notice(void);
/*
 * WKNavigationDelegate webViewWebContentProcessDidTerminate: — the page was stopped. Before it had started (opening it
 * is what stopped it): again without its 3D scene, or, already without it, the app's own notice. After it had started
 * (as the phone may stop it while the app is away): opened again at once; stopped again within a minute, without its
 * 3D scene, or, already without it, after the minute is out.
 */
static void stopped(id self, SEL cmd, id webView) {
  (void)cmd;
  if (webView != web_) return;                    /* (one let go of already) */
  double since = now() - stoppedAt_;
  stoppedAt_ = now();
  sayC(started_ ? "web process stopped, after the page had started" : "web process stopped, before the page started");
  if (!started_) {
    reveal();
    if (!safe_) safety(true);
    else notice();
    return;
  }
  if (since < 60 && !safe_) {
    safety(true);
    return;
  }
  double wait = since < 60 ? 60 - since : 0.0;
  MSG(void, SEL, id, double)(self, sel("performSelector:withObject:afterDelay:"), sel("reopen"), (id)0, wait);
}

/* -- The page's start, watched ------------------------------------------------------------------------------------- */

/* A fresh web view in the old one's place: the old one, and the process it had, let go of. */
static void fresh(void) {
  if (!window_ || !delegate_ || !web_) return;
  id old = web_;
  id holder = MSG(id)(old, sel("superview"));
  if (!holder) holder = MSG(id)(MSG(id)(window_, sel("rootViewController")), sel("view"));
  id web = webView(delegate_, MSG(Rect)(holder, sel("bounds")));
  MSG(void, unsigned long)(web, sel("setAutoresizingMask:"), 18 /* flexible width and height */);
  MSG(void, id)(old, sel("setNavigationDelegate:"), (id)0);
  MSG(void, id)(old, sel("setUIDelegate:"), (id)0);
  MSG(void, id)(MSG(id)(MSG(id)(old, sel("configuration")), sel("userContentController")), sel("removeScriptMessageHandlerForName:"), string("pocketgod"));
  MSG(void, id)(holder, sel("addSubview:"), web);
  MSG(void)(old, sel("removeFromSuperview"));
  web_ = web;
  release(web);
  sayC("a fresh web view (a new web process)");
}

/* The app's own notice, when even the page without its 3D scene didn't start: a tap tries again. */
static void notice(void) {
  if (notice_ || !window_ || !delegate_) return;
  Rect b = MSG(Rect)(window_, sel("bounds"));
  Rect inside = {b.x + 32, b.y, b.width - 64, b.height};
  id label = MSG(id, Rect)(MSG(id)(class("UILabel"), sel("alloc")), sel("initWithFrame:"), inside);
  MSG(void, long)(label, sel("setNumberOfLines:"), 0);
  MSG(void, long)(label, sel("setTextAlignment:"), 1 /* NSTextAlignmentCenter */);
  MSG(void, id)(label, sel("setTextColor:"), MSG(id)(class("UIColor"), sel("labelColor")));
  MSG(void, id)(label, sel("setBackgroundColor:"), backdrop());
  MSG(void, id)(label, sel("setText:"), string("PocketGod's page didn't start on this phone, even without its 3D scene.\n\nTap to try again."));
  MSG(void, unsigned long)(label, sel("setAutoresizingMask:"), 18 /* flexible width and height */);
  MSG(void, bool)(label, sel("setUserInteractionEnabled:"), true);
  id tap = MSG(id, id, SEL)(MSG(id)(class("UITapGestureRecognizer"), sel("alloc")), sel("initWithTarget:action:"), delegate_, sel("retry"));
  MSG(void, id)(label, sel("addGestureRecognizer:"), tap);
  release(tap);
  if (panel_) MSG(void, id, id)(window_, sel("insertSubview:belowSubview:"), label, panel_);
  else MSG(void, id)(window_, sel("addSubview:"), label);
  notice_ = label;
  sayC("the app's own notice shown");
  reveal();
}
static void unnotice(void) {
  if (!notice_) return;
  MSG(void)(notice_, sel("removeFromSuperview"));
  release(notice_);
  notice_ = 0;
}

/* The watch over the page's start: 10 seconds while the app is in front, from each time it is opened. */
static void arm(void) {
  if (!delegate_) return;
  MSG(void, id, SEL, id)(class("NSObject"), sel("cancelPreviousPerformRequestsWithTarget:selector:object:"), delegate_, sel("watch"), (id)0);
  if (started_ || failed_ || !front_) return;
  MSG(void, SEL, id, double)(delegate_, sel("performSelector:withObject:afterDelay:"), sel("watch"), (id)0, 10.0);
}
/* Not started, and no word from the page: without its 3D scene, or, already without it, the app's own notice. */
static void watch(id self, SEL cmd) {
  (void)self, (void)cmd;
  if (started_ || failed_ || !front_) return;
  sayC("10 s and no word from the page that it started");
  reveal();
  if (!safe_) safety(true);
  else notice();
}
/* The page has started ({started: true}): nothing more to watch. */
static void begun(void) {
  started_ = true;
  sayC("page started");
  if (pair_ && web_) {
    id list = MSG(id)(class("NSMutableArray"), sel("array"));
    MSG(void, id)(list, sel("addObject:"), pair_);
    id data = MSG(id, id, unsigned long, id *)(class("NSJSONSerialization"), sel("dataWithJSONObject:options:error:"), list, 0, (id *)0);
    id json = data ? MSG(id, id, unsigned long)(MSG(id)(class("NSString"), sel("alloc")), sel("initWithData:encoding:"), data, 4) : 0;
    if (json) {
      id js = join(join(string("(function(a){window.pgPair&&pgPair(a[0])})("), json), string(")"));
      MSG(void, id, id)(web_, sel("evaluateJavaScript:completionHandler:"), js, (id)0);
      release(json);
    }
    release(pair_);
    pair_ = 0;
  }
  unnotice();
  arm();
  if (front_ && motionOn_ && delegate_) moving(delegate_);
}
/* The page shows its own notice ({failed: true}): it is answering, so the app leaves the choice to it. */
static void gave(void) {
  failed_ = true;
  sayC("page shows its own notice");
  reveal();
  arm();
}
/* Once more, in a fresh web view: the app's notice tapped, or the 3D scene turned off or on. (A message of the run
   loop's own, so that the web view a message or a stop came from isn't let go of while it is still speaking.) */
static void retry(id self, SEL cmd) {
  (void)self, (void)cmd;
  unnotice();
  fresh();
  open();
}
/* The 3D scene off (kept for this version of the app) or back on; the page opened again in a fresh web view. */
static void safety(bool on) {
  safe_ = on;
  if (on) {
    id ours = info("CFBundleVersion");
    MSG(void, id, id)(defaults(), sel("setObject:forKey:"), ours ? ours : string("-"), string("safe"));
  } else {
    MSG(void, id)(defaults(), sel("removeObjectForKey:"), string("safe"));
  }
  if (delegate_) MSG(void, SEL, id, double)(delegate_, sel("performSelector:withObject:afterDelay:"), sel("retry"), (id)0, 0.0);
}

/* The start log's keys, and its first line (a tap folds it). */
static void again(id self, SEL cmd) {
  sayC("tapped: open again");
  retry(self, cmd);
}
static void toggleScene(id self, SEL cmd) {
  (void)self, (void)cmd;
  sayC(safe_ ? "tapped: 3D scene on" : "tapped: 3D scene off");
  safety(!safe_);
  keys();
}
static void toggleMotion(id self, SEL cmd) {
  (void)cmd;
  motionOn_ = !motionOn_;
  sayC(motionOn_ ? "tapped: motion on" : "tapped: motion off");
  if (motionOn_) {
    if (started_ && front_) moving(self);
  } else {
    wake();
    if (frames_) MSG(void, bool)(frames_, sel("setPaused:"), true);
    if (motion_) MSG(void)(motion_, sel("stopDeviceMotionUpdates"));
  }
  keys();
}
static void fold(id self, SEL cmd) {
  folded_ = !folded_;
  tick(self, cmd);
}



/* -- The phone's files --------------------------------------------------------------------------------------------- */

/*
 * The page asks, for agents on the computer, {files: {id, op, ...}}; the answer goes back to it as pgFiles(id, answer).
 * Agents see PocketGod's own folder alone (0.0.20), on every iPhone (installed by TrollStore or signed with an Apple
 * ID, sandboxed alike: 0.0.21): its Documents, which the Files app shows as On My iPhone > PocketGod (Info.plist's
 * UIFileSharingEnabled and LSSupportsOpeningDocumentsInPlace), read in full; and its Downloads in it (made when
 * missing), the one place they may write. Paths are "<folder>/<path in it>": "Downloads/..." or "PocketGod/..."; the
 * PocketGod folder's own listing leaves out its Downloads, listed on its own. Nothing else is opened: no folder picked
 * in Files, no typed path. A path is put together from its parts, none of them "." or "..", and must still be inside
 * its folder once its links are followed.
 *
 *   grants           {downloads: {where, path}, folder: {where, path}}: where the two are, in the Files app's words
 *   list {path}      [{name, dir, size}]: "" gives the two folders
 *   read {path, max} {kind: "text", text} or {kind: "binary", size, type}
 *   write {path, text}  only under Downloads
 *   put {path, data, part, parts, size}  only under Downloads: a file of any kind sent from the computer (0.0.24), in
 *                    parts, each its bytes in base64; put together beside it (".<name>.part") and, after the last
 *                    part, checked against its size and put in its place
 *
 * Before 0.0.20 the user could also let agents read folders picked in Files or typed as paths, kept in the app's
 * settings (files.read, files.write): forgetOldFolders removes those as the app starts.
 */

typedef struct {
  unsigned long location, length;
} Range;

static id dict(void) { return MSG(id)(class("NSMutableDictionary"), sel("dictionary")); }
static void put(id d, const char *key, id value) { if (value) MSG(void, id, id)(d, sel("setObject:forKey:"), value, string(key)); }
static id yes(bool v) { return MSG(id, bool)(class("NSNumber"), sel("numberWithBool:"), v); }
static id count(long long v) { return MSG(id, long long)(class("NSNumber"), sel("numberWithLongLong:"), v); }
static id said(id d, const char *key) {
  id v = MSG(id, id)(d, sel("objectForKey:"), string(key));
  return v && MSG(bool, id)(v, sel("isKindOfClass:"), class("NSString")) ? v : 0;
}
static long long numberAt(id d, const char *key, long long otherwise) {
  id v = MSG(id, id)(d, sel("objectForKey:"), string(key));
  return v && MSG(bool, id)(v, sel("isKindOfClass:"), class("NSNumber")) ? MSG(long long)(v, sel("longLongValue")) : otherwise;
}

/* The answer, to the page: pgFiles(id, answer). */
static void answer(id ident, id body) {
  if (!web_ || !ident) return;
  id pair = MSG(id)(class("NSMutableArray"), sel("array"));
  MSG(void, id)(pair, sel("addObject:"), ident);
  MSG(void, id)(pair, sel("addObject:"), body);
  id error = 0;
  id data = MSG(id, id, unsigned long, id *)(class("NSJSONSerialization"), sel("dataWithJSONObject:options:error:"), pair, 0, &error);
  if (!data) return;
  id json = MSG(id, id, unsigned long)(MSG(id)(class("NSString"), sel("alloc")), sel("initWithData:encoding:"), data, 4);
  id head = string("(function(a){window.pgFiles&&pgFiles(a[0],a[1])})(");
  id js = MSG(id, id)(MSG(id, id)(head, sel("stringByAppendingString:"), json), sel("stringByAppendingString:"), string(")"));
  release(json);
  MSG(void, id, id)(web_, sel("evaluateJavaScript:completionHandler:"), js, (id)0);
}
static void refuse(id ident, const char *why) {
  id d = dict();
  put(d, "ok", yes(false));
  put(d, "text", string(why));
  answer(ident, d);
}

static id fileManager(void) { return MSG(id)(class("NSFileManager"), sel("defaultManager")); }

/* PocketGod's own folder: its Documents, On My iPhone > PocketGod in the Files app. */
static id ownFolder(void) {
  return MSG(id, unsigned long, unsigned long, id, bool, id *)(fileManager(), sel("URLForDirectory:inDomain:appropriateForURL:create:error:"), 9 /* documents */, 1 /* the user's */, (id)0, true, (id *)0);
}

/* Its Downloads, made when missing: the one place agents write. */
static id ownDownloads(void) {
  id docs = ownFolder();
  if (!docs) return 0;
  id url = MSG(id, id)(docs, sel("URLByAppendingPathComponent:"), string("Downloads"));
  MSG(bool, id, bool, id, id *)(fileManager(), sel("createDirectoryAtURL:withIntermediateDirectories:attributes:error:"), url, true, (id)0, (id *)0);
  return url;
}

/* The settings of folders let in before 0.0.20, gone with them (removing what isn't there changes nothing). */
static void forgetOldFolders(void) {
  MSG(void, id)(defaults(), sel("removeObjectForKey:"), string("files.read"));
  MSG(void, id)(defaults(), sel("removeObjectForKey:"), string("files.write"));
}

/* A path with its links followed (and "/private" left off the front, as iOS does for a place that exists). */
static id followed(id url) {
  return MSG(id)(MSG(id)(MSG(id)(url, sel("URLByStandardizingPath")), sel("URLByResolvingSymlinksInPath")), sel("path"));
}

/*
 * The URL for a path inside root, from its parts (parts[from] on; none may be "." or ".."), or nothing if it would lead
 * outside root. The nearest part of it that exists, its links followed, must be root or inside it; below that come
 * only plain names, still to be made.
 */
static id inside(id root, id parts, unsigned long from) {
  id url = root;
  unsigned long n = MSG(unsigned long)(parts, sel("count"));
  for (unsigned long i = from; i < n; i++) {
    id part = MSG(id, unsigned long)(parts, sel("objectAtIndex:"), i);
    if (is(part, ".") || is(part, "..")) return 0;
    url = MSG(id, id)(url, sel("URLByAppendingPathComponent:"), part);
  }
  id near = url;
  for (int up = 0; !MSG(bool, id)(fileManager(), sel("fileExistsAtPath:"), MSG(id)(near, sel("path"))); up++) {
    if (up > 64) return 0;
    near = MSG(id)(near, sel("URLByDeletingLastPathComponent"));
  }
  id rootPath = followed(root), path = followed(near);
  id prefix = MSG(id, id)(rootPath, sel("stringByAppendingString:"), string("/"));
  if (!MSG(bool, id)(path, sel("isEqualToString:"), rootPath) && !MSG(bool, id)(path, sel("hasPrefix:"), prefix)) return 0;
  return url;
}

/* The two folders, as a listing: Downloads, then PocketGod. */
static void listRoots(id ident) {
  id out = MSG(id)(class("NSMutableArray"), sel("array"));
  const char *names[] = {"Downloads", "PocketGod"};
  for (int i = 0; i < 2; i++) {
    id e = dict();
    put(e, "name", string(names[i]));
    put(e, "dir", yes(true));
    MSG(void, id)(out, sel("addObject:"), e);
  }
  id d = dict();
  put(d, "ok", yes(true));
  put(d, "entries", out);
  answer(ident, d);
}

/* list, read and write, on one path. */
static void onPath(id ident, id op, id path, id ask) {
  path = MSG(id, id, id)(path, sel("stringByReplacingOccurrencesOfString:withString:"), string("\\"), string("/"));
  id all = MSG(id, id)(path, sel("componentsSeparatedByString:"), string("/"));
  id parts = MSG(id)(class("NSMutableArray"), sel("array"));
  unsigned long given = MSG(unsigned long)(all, sel("count"));
  for (unsigned long i = 0; i < given; i++) {
    id part = MSG(id, unsigned long)(all, sel("objectAtIndex:"), i);
    if (MSG(unsigned long)(part, sel("length"))) MSG(void, id)(parts, sel("addObject:"), part);
  }
  if (!MSG(unsigned long)(parts, sel("count"))) {
    if (is(op, "list")) return listRoots(ident);
    return refuse(ident, "Name a file in Downloads or PocketGod.");
  }
  id first = MSG(id, unsigned long)(parts, sel("objectAtIndex:"), 0);
  bool writable = is(first, "Downloads");
  if (!writable && !is(first, "PocketGod")) return refuse(ident, "No such folder here: agents see Downloads and PocketGod on this phone.");
  if ((is(op, "write") || is(op, "put")) && !writable) return refuse(ident, "Refused: agents may write only in Downloads on this phone.");
  id root = writable ? ownDownloads() : ownFolder();
  if (!root) return refuse(ident, "PocketGod's folder couldn't be opened.");
  id url = inside(root, parts, 1);
  if (!url) return refuse(ident, "Refused: that path leads outside its folder.");
  id fm = fileManager();
  id d = dict();
  id error = 0;
  if (is(op, "list")) {
    id items = MSG(id, id, id, unsigned long, id *)(fm, sel("contentsOfDirectoryAtURL:includingPropertiesForKeys:options:error:"), url, (id)0, 4 /* skip hidden */, &error);
    if (!items) return refuse(ident, "It couldn't be listed (not a folder, or not there).");
    bool top = MSG(unsigned long)(parts, sel("count")) == 1;
    id out = MSG(id)(class("NSMutableArray"), sel("array"));
    unsigned long n = MSG(unsigned long)(items, sel("count"));
    for (unsigned long i = 0; i < n && i < 500; i++) {
      id item = MSG(id, unsigned long)(items, sel("objectAtIndex:"), i);
      id name = MSG(id)(item, sel("lastPathComponent"));
      if (!writable && top && is(name, "Downloads")) continue;     /* (listed on its own) */
      bool dir = false;
      MSG(bool, id, bool *)(fm, sel("fileExistsAtPath:isDirectory:"), MSG(id)(item, sel("path")), &dir);
      id attrs = MSG(id, id, id *)(fm, sel("attributesOfItemAtPath:error:"), MSG(id)(item, sel("path")), (id *)0);
      id e = dict();
      put(e, "name", name);
      put(e, "dir", yes(dir));
      put(e, "size", attrs ? MSG(id, id)(attrs, sel("objectForKey:"), string("NSFileSize")) : count(0));
      MSG(void, id)(out, sel("addObject:"), e);
    }
    put(d, "ok", yes(true));
    put(d, "entries", out);
  } else if (is(op, "read")) {
    id attrs = MSG(id, id, id *)(fm, sel("attributesOfItemAtPath:error:"), MSG(id)(url, sel("path")), (id *)0);
    long long size = attrs ? MSG(long long)(MSG(id, id)(attrs, sel("objectForKey:"), string("NSFileSize")), sel("longLongValue")) : -1;
    id max = MSG(id, id)(ask, sel("objectForKey:"), string("max"));
    long long most = max ? MSG(long long)(max, sel("longLongValue")) : 200000;
    if (size < 0) return refuse(ident, "No such file.");
    id data = MSG(id, id, unsigned long, id *)(class("NSData"), sel("dataWithContentsOfURL:options:error:"), url, 1 /* mapped if safe */, &error);
    if (!data) return refuse(ident, "It couldn't be read.");
    unsigned long length = MSG(unsigned long)(data, sel("length"));
    if ((long long)length > most) data = MSG(id, Range)(data, sel("subdataWithRange:"), (Range){0, (unsigned long)most});
    const unsigned char *bytes = MSG(const unsigned char *)(data, sel("bytes"));
    unsigned long look = MSG(unsigned long)(data, sel("length"));
    bool text = true;
    for (unsigned long i = 0; i < look && i < 8000; i++) if (!bytes[i]) { text = false; break; }
    id words = 0;
    /* Cut short in the middle of a character, the text is read up to that character. */
    for (unsigned long less = 0; text && !words && less < 4 && less < look; less++) {
      id part = less ? MSG(id, Range)(data, sel("subdataWithRange:"), (Range){0, look - less}) : data;
      words = MSG(id, id, unsigned long)(MSG(id)(class("NSString"), sel("alloc")), sel("initWithData:encoding:"), part, 4);
    }
    put(d, "ok", yes(true));
    put(d, "size", count(size));
    if (words) {
      put(d, "kind", string("text"));
      put(d, "text", (long long)length > most ? MSG(id, id)(words, sel("stringByAppendingString:"), string("\n(... the rest left out)")) : words);
      release(words);
    } else {
      put(d, "kind", string("binary"));
      put(d, "type", MSG(id)(url, sel("pathExtension")));
    }
  } else if (is(op, "write")) {
    id text = said(ask, "text");
    if (!text) text = string("");
    MSG(bool, id, bool, id, id *)(fm, sel("createDirectoryAtURL:withIntermediateDirectories:attributes:error:"), MSG(id)(url, sel("URLByDeletingLastPathComponent")), true, (id)0, (id *)0);
    bool ok = MSG(bool, id, bool, unsigned long, id *)(text, sel("writeToURL:atomically:encoding:error:"), url, true, 4, &error);
    put(d, "ok", yes(ok));
    put(d, "text", ok ? MSG(id, id)(string("Written on the phone: "), sel("stringByAppendingString:"), path) : string("It couldn't be written."));
  } else if (is(op, "put")) {
    /* One part of a file sent from the computer (0.0.24): its bytes, from base64, at the end of the file being put
       together beside it (".<name>.part", started afresh by the first part); after the last, the whole is checked
       against its size and put in its place, replacing any file there. */
    bool folderThere = false;
    if (MSG(unsigned long)(parts, sel("count")) < 2) return refuse(ident, "Name a file in Downloads.");
    if (MSG(bool, id, bool *)(fm, sel("fileExistsAtPath:isDirectory:"), MSG(id)(url, sel("path")), &folderThere) && folderThere)
      return refuse(ident, "A folder has that name there: it was left as it is.");
    id given = said(ask, "data");
    id bytes = given ? MSG(id, id, unsigned long)(MSG(id)(class("NSData"), sel("alloc")), sel("initWithBase64EncodedString:options:"), given, 0) : 0;
    if (!bytes) return refuse(ident, "That part didn't come whole (not base64).");
    long long part = numberAt(ask, "part", 0), total = numberAt(ask, "parts", 1), size = numberAt(ask, "size", -1);
    id folder = MSG(id)(url, sel("URLByDeletingLastPathComponent"));
    id name = join(join(string("."), MSG(id)(url, sel("lastPathComponent"))), string(".part"));
    id partial = MSG(id, id)(folder, sel("URLByAppendingPathComponent:"), name);
    MSG(bool, id, bool, id, id *)(fm, sel("createDirectoryAtURL:withIntermediateDirectories:attributes:error:"), folder, true, (id)0, (id *)0);
    bool ok;
    if (part <= 0) {
      ok = MSG(bool, id, unsigned long, id *)(bytes, sel("writeToURL:options:error:"), partial, 1 /* atomically */, &error);
    } else {
      id handle = MSG(id, id, id *)(class("NSFileHandle"), sel("fileHandleForWritingToURL:error:"), partial, &error);
      unsigned long long end = 0;
      ok = handle && MSG(bool, unsigned long long *, id *)(handle, sel("seekToEndReturningOffset:error:"), &end, &error)
           && MSG(bool, id, id *)(handle, sel("writeData:error:"), bytes, &error);
      if (handle) MSG(bool, id *)(handle, sel("closeAndReturnError:"), (id *)0);
    }
    release(bytes);
    if (!ok) {
      MSG(bool, id, id *)(fm, sel("removeItemAtURL:error:"), partial, (id *)0);
      return refuse(ident, "It couldn't be written.");
    }
    if (part + 1 < total) {
      put(d, "ok", yes(true));
      put(d, "text", join(join(string("Part "), numberText((double)(part + 1), 0)), join(join(string(" of "), numberText((double)total, 0)), string(" on the phone."))));
    } else {
      id attrs = MSG(id, id, id *)(fm, sel("attributesOfItemAtPath:error:"), MSG(id)(partial, sel("path")), (id *)0);
      long long got = attrs ? MSG(long long)(MSG(id, id)(attrs, sel("objectForKey:"), string("NSFileSize")), sel("longLongValue")) : -1;
      if (size >= 0 && got != size) {
        MSG(bool, id, id *)(fm, sel("removeItemAtURL:error:"), partial, (id *)0);
        return refuse(ident, "It came short on the phone and was let go: send it again.");
      }
      if (MSG(bool, id, bool *)(fm, sel("fileExistsAtPath:isDirectory:"), MSG(id)(url, sel("path")), &folderThere) && folderThere) {
        MSG(bool, id, id *)(fm, sel("removeItemAtURL:error:"), partial, (id *)0);
        return refuse(ident, "A folder has that name there: it was left as it is.");
      }
      MSG(bool, id, id *)(fm, sel("removeItemAtURL:error:"), url, (id *)0);
      if (!MSG(bool, id, id, id *)(fm, sel("moveItemAtURL:toURL:error:"), partial, url, &error)) {
        MSG(bool, id, id *)(fm, sel("removeItemAtURL:error:"), partial, (id *)0);
        return refuse(ident, "It couldn't be put in its place.");
      }
      put(d, "ok", yes(true));
      put(d, "text", join(join(join(string("Written on the phone: "), path), string(" (")), join(numberText((double)got, 0), string(" bytes)"))));
    }
  } else {
    put(d, "ok", yes(false));
    put(d, "text", string("Not something this phone does."));
  }
  answer(ident, d);
}

static void filesAsked(id self, id ask) {
  (void)self;
  id ident = said(ask, "id");
  id op = said(ask, "op");
  if (!ident || !op) return;
  if (is(op, "grants")) {
    id d = dict();
    put(d, "ok", yes(true));
    id dl = dict(), folder = dict();
    id down = ownDownloads(), docs = ownFolder();
    put(dl, "where", string("On My iPhone \u203a PocketGod \u203a Downloads"));
    put(dl, "path", down ? MSG(id)(down, sel("path")) : 0);
    put(folder, "where", string("On My iPhone \u203a PocketGod"));
    put(folder, "path", docs ? MSG(id)(docs, sel("path")) : 0);
    put(d, "downloads", dl);
    put(d, "folder", folder);
    return answer(ident, d);
  }
  id path = said(ask, "path");
  if (!path) path = string("");
  onPath(ident, op, path, ask);
}

static void conform(Class cls, const char *name) {
  Protocol *protocol = objc_getProtocol(name);
  if (protocol) class_addProtocol(cls, protocol);
}

int main(int argc, char *argv[]) {
  t0_ = now();
  Class delegate = objc_allocateClassPair(objc_getClass("UIResponder"), "PGAppDelegate", 0);
  class_addMethod(delegate, sel("application:didFinishLaunchingWithOptions:"), (IMP)launched, "B@:@@");
  class_addMethod(delegate, sel("applicationDidReceiveMemoryWarning:"), (IMP)lowMemory, "v@:@");
  conform(delegate, "UIApplicationDelegate");
  objc_registerClassPair(delegate);

  /* Named in the app's Info.plist (scripts/build-ipa.mjs) as its scenes' delegate; the web view's too. */
  Class scene = objc_allocateClassPair(objc_getClass("UIResponder"), "PGSceneDelegate", 0);
  class_addMethod(scene, sel("scene:willConnectToSession:options:"), (IMP)connected, "v@:@@@");
  class_addMethod(scene, sel("scene:openURLContexts:"), (IMP)linked, "v@:@@");
  class_addMethod(scene, sel("window"), (IMP)windowOf, "@@:");
  class_addMethod(scene, sel("webView:decidePolicyForNavigationAction:decisionHandler:"), (IMP)decide, "v@:@@@?");
  class_addMethod(scene, sel("webView:didCommitNavigation:"), (IMP)committed, "v@:@@");
  class_addMethod(scene, sel("reopen"), (IMP)reopen, "v@:");
  class_addMethod(scene, sel("webViewWebContentProcessDidTerminate:"), (IMP)stopped, "v@:@");
  class_addMethod(scene, sel("userContentController:didReceiveScriptMessage:"), (IMP)told, "v@:@@");
  class_addMethod(scene, sel("webView:requestDeviceOrientationAndMotionPermissionForOrigin:initiatedByFrame:decisionHandler:"), (IMP)motion, "v@:@@@@?");
  class_addMethod(scene, sel("frame:"), (IMP)frame, "v@:@");
  class_addMethod(scene, sel("glance"), (IMP)glance, "v@:");
  class_addMethod(scene, sel("sceneWillEnterForeground:"), (IMP)front, "v@:@");
  class_addMethod(scene, sel("sceneDidEnterBackground:"), (IMP)away, "v@:@");
  class_addMethod(scene, sel("watch"), (IMP)watch, "v@:");
  class_addMethod(scene, sel("tick"), (IMP)tick, "v@:");
  class_addMethod(scene, sel("fold"), (IMP)fold, "v@:");
  class_addMethod(scene, sel("again"), (IMP)again, "v@:");
  class_addMethod(scene, sel("toggleScene"), (IMP)toggleScene, "v@:");
  class_addMethod(scene, sel("toggleMotion"), (IMP)toggleMotion, "v@:");
  class_addMethod(scene, sel("webView:didStartProvisionalNavigation:"), (IMP)loading, "v@:@@");
  class_addMethod(scene, sel("webView:didFinishNavigation:"), (IMP)loaded, "v@:@@");
  class_addMethod(scene, sel("webView:didFailNavigation:withError:"), (IMP)unloaded, "v@:@@@");
  class_addMethod(scene, sel("webView:didFailProvisionalNavigation:withError:"), (IMP)unloaded, "v@:@@@");
  class_addMethod(scene, sel("retry"), (IMP)retry, "v@:");
  conform(scene, "UIWindowSceneDelegate");
  conform(scene, "WKNavigationDelegate");
  conform(scene, "WKScriptMessageHandler");
  conform(scene, "WKUIDelegate");
  objc_registerClassPair(scene);

  id name = MSG(id, const char *)(MSG(id)(class("NSString"), sel("alloc")), sel("initWithUTF8String:"), "PGAppDelegate");
  return UIApplicationMain(argc, argv, 0, name);
}
