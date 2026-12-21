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
 * place they may write here; and (0.0.25, see "The phone itself") for where the phone is, its senses, a web request
 * made from it, a notification, and something opened, as agents ask once the user lets them.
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
static bool folded_, motionOn_ = true, pageMotion_ = true;   /* (0.0.28: pageMotion_, the page's: false behind a still background) */
static double beatAt_ = -1;
static long motionSent_;
static char *number(char *s, double v, int places);
static void conform(Class cls, const char *name);
static void crashes(id ident, id ask);
static void appLook(id ident, id ask);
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
static id app_;                               /* (the app's delegate: the phone itself, below) */

/* UIApplicationDelegate application:didFinishLaunchingWithOptions: — the page, read from the app. */
static bool launched(id self, SEL cmd, id application, id options) {
  (void)self, (void)cmd, (void)application, (void)options;
  id path = MSG(id, id, id)(MSG(id)(class("NSBundle"), sel("mainBundle")), sel("pathForResource:ofType:"), string("index"), string("html"));
  page_ = MSG(id, id)(MSG(id)(class("NSData"), sel("alloc")), sel("initWithContentsOfFile:"), path);
  if (!page_) sayC("the page isn't in the app (index.html)");
  else say(join(join(string("app launched; the page in it: "), numberText(MSG(unsigned long)(page_, sel("length")) / 1024.0, 0)), string(" kB")));
  forgetOldFolders();
  /* (0.0.25) Notifications agents ask for show while PocketGod is open too (noteShow): the center's delegate is
     this one, set as the app starts, as iOS asks. */
  app_ = self;
  MSG(void, id)(MSG(id)((id)&OBJC_CLASS_$_UNUserNotificationCenter, sel("currentNotificationCenter")), sel("setDelegate:"), self);
  return true;
}

/* UIApplicationDelegate applicationDidReceiveMemoryWarning: */
static void lowMemory(id self, SEL cmd, id application) {
  (void)self, (void)cmd, (void)application;
  sayC("memory warning");
}

static id foreword(bool cold);
/* (0.0.38) The pages opened since the app started, and whether its scene came back from the app switcher (restored_:
   iOS ended the app there, to free memory say, and kept its scene; keepScene): a cold start is its first page, with
   no scene kept. */
static int pageOpens_;
static bool restored_;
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
  /* (0.0.38) Told before it runs, this time: whether it is the app's first page since it started (a cold start). */
  bool cold = pageOpens_++ == 0 && !restored_;
  id content = MSG(id)(MSG(id)(web_, sel("configuration")), sel("userContentController"));
  MSG(void)(content, sel("removeAllUserScripts"));
  id script = MSG(id, id, long, bool)(MSG(id)(class("WKUserScript"), sel("alloc")), sel("initWithSource:injectionTime:forMainFrameOnly:"),
                                     foreword(cold), 0 /* WKUserScriptInjectionTimeAtDocumentStart */, true);
  MSG(void, id)(content, sel("addUserScript:"), script);
  release(script);
  say(join(join(join(string("opening the page as "), host_), string(safe_ ? ", 3D scene off" : "")), string(cold ? ", cold start" : ", again")));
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
static void pageMotion(bool on);
static void moving(id self);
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
static void appsAsked(id self, id ask);           /* (0.0.30: the apps PocketGod houses, below) */
static void appSaid(id view, id body);
static void told(id self, SEL cmd, id controller, id message) {
  (void)self, (void)cmd, (void)controller;
  id body = MSG(id)(message, sel("body"));
  if (is(MSG(id)(message, sel("name")), "pgapp")) { appSaid(MSG(id)(message, sel("webView")), body); return; }
  if (body && MSG(bool, id)(body, sel("isKindOfClass:"), class("NSDictionary"))) {
    id kind = MSG(id, id)(body, sel("objectForKey:"), string("haptic"));
    if (kind && MSG(bool, id)(kind, sel("isKindOfClass:"), class("NSString"))) haptic(kind);
    id files = MSG(id, id)(body, sel("objectForKey:"), string("files"));
    if (files && MSG(bool, id)(files, sel("isKindOfClass:"), class("NSDictionary"))) filesAsked(self, files);
    id apps = MSG(id, id)(body, sel("objectForKey:"), string("apps"));
    if (apps && MSG(bool, id)(apps, sel("isKindOfClass:"), class("NSDictionary"))) appsAsked(self, apps);
    id line = MSG(id, id)(body, sel("objectForKey:"), string("log"));
    if (line && MSG(bool, id)(line, sel("isKindOfClass:"), class("NSString"))) say(join(string("page: "), line));
    if (MSG(id, id)(body, sel("objectForKey:"), string("beat"))) beatAt_ = now();
    if (MSG(id, id)(body, sel("objectForKey:"), string("net"))) net();
    bool v;
    if (yesFor(body, "started", &v) && v) begun();
    if (yesFor(body, "failed", &v) && v) gave();
    if (yesFor(body, "safe", &v)) safety(v);
    if (yesFor(body, "saving", &v)) saveMotion(v);
    if (yesFor(body, "motion", &v)) pageMotion(v);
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
/* (0.0.28) The page's background: a still one needs no motion at all ({motion: false}): none read, no frames watched,
   until a 3D one is chosen again ({motion: true}). */
static void pageMotion(bool on) {
  if (on == pageMotion_) return;
  pageMotion_ = on;
  sayC(on ? "3D background: motion read" : "still background: no motion read");
  if (on) { if (started_ && front_ && motionOn_ && delegate_) moving(delegate_); return; }
  wake();
  if (frames_) MSG(void, bool)(frames_, sel("setPaused:"), true);
  if (motion_) MSG(void)(motion_, sel("stopDeviceMotionUpdates"));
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
  if (started_ && motionOn_ && pageMotion_) moving(self);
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

/* What the page is told before it runs: what the app was built for (devices.json, at the build: plain words only),
   whether its 3D scene is off, and (0.0.38) whether it is the first page of the app's process (window.PG_COLD: its
   launch picture plays then only; opened again while the app runs, after a pairing code scanned or the page stopped
   while the app was away, it shows still). */
static id foreword(bool cold) {
  id js = string(cold ? "window.PG_COLD=true;window.PG_DEVICE={model:\"" : "window.PG_COLD=false;window.PG_DEVICE={model:\"");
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
  /* (0.0.25) The camera's picture, in the page's own sheet, plays in place (not full screen), and without a tap. */
  MSG(void, bool)(configuration, sel("setAllowsInlineMediaPlayback:"), true);
  MSG(void, unsigned long)(configuration, sel("setMediaTypesRequiringUserActionForPlayback:"), 0 /* WKAudiovisualMediaTypeNone */);
  id pool = make("WKProcessPool");
  MSG(void, id)(configuration, sel("setProcessPool:"), pool);
  release(pool);
  id content = MSG(id)(configuration, sel("userContentController"));
  /* The page's way to give the computer's address: window.webkit.messageHandlers.pocketgod.postMessage(address). */
  MSG(void, id, id)(content, sel("addScriptMessageHandler:name:"), self, string("pocketgod"));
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
  (void)cmd, (void)options;
  delegate_ = self;
  front_ = true;
  restored_ = MSG(id)(session, sel("stateRestorationActivity")) != 0;      /* (0.0.38: back from the app switcher) */
  if (restored_) sayC("its scene kept from before (back from the app switcher)");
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

/* A block, as the runtime lays one out: what it does is at `invoke`, which is given the block first. Its type is each
   block's own, so `invoke` is called through that (DECIDE, or a cast at the call), from no other: a newer clang's
   -Wextra (-Wcast-function-type-mismatch, clang 19 and on) stops the build at a cast between two different ones. */
struct block {
  void *isa;
  int32_t flags;
  int32_t reserved;
  void (*invoke)(void);
};
/* A decision handler taking an NSInteger (WebKit's policies and permissions). */
#define DECIDE(b, value) ((void (*)(struct block *, long))(b)->invoke)((b), (value))
static bool appDecide(id webView, id action, struct block *decided);       /* (0.0.30: an app's own view: below) */
static bool appEnded(id webView, id error, bool gone);

/*
 * WKNavigationDelegate webView:decidePolicyForNavigationAction:decisionHandler: — the page opens in the web view, as
 * it is opened here; asked for again otherwise, as on a reload, it is opened here again, a moment later. Anything
 * else (a link in an answer) goes to the app the phone has for it: Safari.
 */
static void decide(id self, SEL cmd, id webView, id action, struct block *decided) {
  (void)cmd;
  if (webView != web_ && appDecide(webView, action, decided)) return;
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
  DECIDE(decided, here ? 1 /* WKNavigationActionPolicyAllow */ : 0 /* Cancel */);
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
  DECIDE(decided, ours ? 1 /* WKPermissionDecisionGrant */ : 2 /* WKPermissionDecisionDeny */);
}

static void appStep(id webView, id ident, const char *step, id text);   /* (0.0.38: an app's start, step by step) */
/* WKNavigationDelegate webView:didCommitNavigation: — the page is under way, whether or not the web view asked first. */
static void committed(id self, SEL cmd, id webView, id navigation) {
  (void)self, (void)cmd, (void)navigation;
  if (webView != web_) { appStep(webView, 0, "begun", string("its page began loading")); return; }
  opening_ = false;
  sayC("page under way (committed)");
}
/* WKNavigationDelegate: the page begun, loaded, or not loaded. */
static void loading(id self, SEL cmd, id webView, id navigation) {
  (void)self, (void)cmd, (void)navigation;
  if (webView != web_) { appStep(webView, 0, "asking", string("its view asked for its page")); return; }
  sayC("page loading");
}
static void loaded(id self, SEL cmd, id webView, id navigation) {
  (void)self, (void)cmd, (void)navigation;
  if (webView != web_) { appStep(webView, 0, "loaded", string("its page loaded")); return; }
  sayC("page loaded");
}
static void unloaded(id self, SEL cmd, id webView, id navigation, id error) {
  (void)self, (void)cmd, (void)navigation;
  if (webView != web_ && appEnded(webView, error, false)) return;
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
  if (webView != web_ && appEnded(webView, 0, true)) return;      /* (0.0.30: an app's own view) */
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
  if (front_ && motionOn_ && pageMotion_ && delegate_) moving(delegate_);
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
    if (started_ && front_ && pageMotion_) moving(self);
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
 * missing) and, since 0.0.30, its Apps (the apps PocketGod houses: below), the two places they may write. Paths are
 * "<folder>/<path in it>": "Downloads/...", "Apps/..." or "PocketGod/..."; the PocketGod folder's own listing leaves out
 * its Downloads and Apps, listed on their own. Nothing else is opened: no folder picked
 * in Files, no typed path. A path is put together from its parts, none of them "." or "..", and must still be inside
 * its folder once its links are followed.
 *
 *   grants           {downloads: {where, path}, folder: {where, path}}: where the two are, in the Files app's words
 *   list {path}      [{name, dir, size}]: "" gives the three folders
 *   read {path, max} {kind: "text", text} or {kind: "binary", size, type}
 *   write {path, text}  only under Downloads or Apps
 *   put {path, data, part, parts, size}  only under Downloads or Apps: a file of any kind sent from the computer (0.0.24), in
 *                    parts, each its bytes in base64; put together beside it (".<name>.part") and, after the last
 *                    part, checked against its size and put in its place
 *
 * And, for the shell built into PocketGod (0.0.25, the page's src/shell.js), on the same two folders, by the same rules:
 *
 *   stat {path}      {dir, size, mtime}; list's entries carry mtime too (ms since 1970)
 *   get {path, at, max}  bytes of a file of any kind, from at (4 MB a time at most), in base64: {data, size, at, count}
 *   mkdir {path}     a folder in Downloads or Apps, and the folders it goes in
 *   write {path, text, append}, put {..., append}  added to the end of the file there (the shell's >>)
 *   move, copy {from, to}  to a path in Downloads or Apps (moved only from those); a file there replaced, never a folder
 *   trash {path}     from Downloads or Apps to PocketGod's Trash (PocketGod > Trash), never deleted
 *   applook {app, path}  (0.0.30) a picture of a running app as it shows: a PNG written at path (Apps/...)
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

/* (0.0.30) Its Apps, made when missing: the apps PocketGod houses (docs/apps.md), the other place agents write. */
static id ownApps(void) {
  id docs = ownFolder();
  if (!docs) return 0;
  id url = MSG(id, id)(docs, sel("URLByAppendingPathComponent:"), string("Apps"));
  MSG(bool, id, bool, id, id *)(fileManager(), sel("createDirectoryAtURL:withIntermediateDirectories:attributes:error:"), url, true, (id)0, (id *)0);
  return url;
}

/* Its Downloads, made when missing: one of the two places agents write. */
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

/* The three folders, as a listing: Downloads, Apps (0.0.30), then PocketGod. */
static void listRoots(id ident) {
  id out = MSG(id)(class("NSMutableArray"), sel("array"));
  const char *names[] = {"Downloads", "Apps", "PocketGod"};
  for (int i = 0; i < 3; i++) {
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

/* A number for the page (JSON has no NaN or infinity: those, -1, as "not known"). */
static id real(double v) {
  if (v != v || v > 1e300 || v < -1e300) v = -1;
  return MSG(id, double)(class("NSNumber"), sel("numberWithDouble:"), v);
}
static id retain(id object) { return object ? MSG(id)(object, sel("retain")) : 0; }
static id said_(id error) { return error ? MSG(id)(error, sel("localizedDescription")) : 0; }
/* A file's size, and when it last changed (ms since 1970), from its attributes. */
static long long sizeOf(id attrs) {
  id n = attrs ? MSG(id, id)(attrs, sel("objectForKey:"), string("NSFileSize")) : 0;
  return n ? MSG(long long)(n, sel("longLongValue")) : 0;
}
static double changedOf(id attrs) {
  id d = attrs ? MSG(id, id)(attrs, sel("objectForKey:"), string("NSFileModificationDate")) : 0;
  return d ? MSG(double)(d, sel("timeIntervalSince1970")) * 1000.0 : 0;
}
static bool isFolder(id url) {
  bool dir = false;
  return MSG(bool, id, bool *)(fileManager(), sel("fileExistsAtPath:isDirectory:"), MSG(id)(url, sel("path")), &dir) && dir;
}
static bool there(id url) { return MSG(bool, id)(fileManager(), sel("fileExistsAtPath:"), MSG(id)(url, sel("path"))); }

/*
 * A path the page gives ("Downloads/...", "Apps/..." or "PocketGod/..."), as a URL inside its folder; its parts, the
 * folder's name first; whether it is in Downloads or Apps (0.0.30), the two places written. Or nothing, and why not:
 * write asks for one of those two.
 */
static id where(id path, bool write, id *partsOut, bool *inDownloads, const char **why) {
  path = MSG(id, id, id)(path ? path : string(""), sel("stringByReplacingOccurrencesOfString:withString:"), string("\\"), string("/"));
  id all = MSG(id, id)(path, sel("componentsSeparatedByString:"), string("/"));
  id parts = MSG(id)(class("NSMutableArray"), sel("array"));
  unsigned long given = MSG(unsigned long)(all, sel("count"));
  for (unsigned long i = 0; i < given; i++) {
    id part = MSG(id, unsigned long)(all, sel("objectAtIndex:"), i);
    if (MSG(unsigned long)(part, sel("length"))) MSG(void, id)(parts, sel("addObject:"), part);
  }
  if (partsOut) *partsOut = parts;
  if (!MSG(unsigned long)(parts, sel("count"))) { *why = "Name a file in Downloads or PocketGod."; return 0; }
  id first = MSG(id, unsigned long)(parts, sel("objectAtIndex:"), 0);
  bool apps = is(first, "Apps");
  bool writable = apps || is(first, "Downloads");
  if (inDownloads) *inDownloads = writable;
  if (!writable && !is(first, "PocketGod")) { *why = "No such folder here: agents see Downloads, Apps and PocketGod on this phone."; return 0; }
  if (write && !writable) { *why = "Refused: agents may write only in Downloads and Apps on this phone."; return 0; }
  id root = apps ? ownApps() : writable ? ownDownloads() : ownFolder();
  if (!root) { *why = "PocketGod's folder couldn't be opened."; return 0; }
  id url = inside(root, parts, 1);
  if (!url) { *why = "Refused: that path leads outside its folder."; return 0; }
  return url;
}

/* list, stat, read, get, write, put and mkdir, on one path. */
static void onPath(id ident, id op, id path, id ask) {
  bool writes = is(op, "write") || is(op, "put") || is(op, "mkdir");
  id parts = 0;
  bool writable = false;
  const char *why = 0;
  id url = where(path, writes, &parts, &writable, &why);
  if (!url) {
    if (!MSG(unsigned long)(parts, sel("count"))) {
      if (is(op, "list")) return listRoots(ident);
      if (is(op, "stat")) {
        id d = dict();
        put(d, "ok", yes(true));
        put(d, "dir", yes(true));
        put(d, "size", count(0));
        put(d, "mtime", count(0));
        return answer(ident, d);
      }
    }
    return refuse(ident, why);
  }
  path = MSG(id, id)(parts, sel("componentsJoinedByString:"), string("/"));
  id fm = fileManager();
  id d = dict();
  id error = 0;
  if (is(op, "list")) {
    id items = MSG(id, id, id, unsigned long, id *)(fm, sel("contentsOfDirectoryAtURL:includingPropertiesForKeys:options:error:"), url, (id)0, 4 /* skip hidden */, &error);
    if (!items) return refuse(ident, "It couldn't be listed (not a folder, or not there).");
    bool top = MSG(unsigned long)(parts, sel("count")) == 1;
    id out = MSG(id)(class("NSMutableArray"), sel("array"));
    unsigned long n = MSG(unsigned long)(items, sel("count"));
    for (unsigned long i = 0; i < n && i < 5000; i++) {
      id item = MSG(id, unsigned long)(items, sel("objectAtIndex:"), i);
      id name = MSG(id)(item, sel("lastPathComponent"));
      if (!writable && top && (is(name, "Downloads") || is(name, "Apps"))) continue;     /* (listed on their own) */
      id attrs = MSG(id, id, id *)(fm, sel("attributesOfItemAtPath:error:"), MSG(id)(item, sel("path")), (id *)0);
      id e = dict();
      put(e, "name", name);
      put(e, "dir", yes(isFolder(item)));
      put(e, "size", count(sizeOf(attrs)));
      put(e, "mtime", real(changedOf(attrs)));                     /* (0.0.25: for the shell's ls -l, find -mtime) */
      MSG(void, id)(out, sel("addObject:"), e);
    }
    put(d, "ok", yes(true));
    put(d, "entries", out);
  } else if (is(op, "stat")) {
    /* (0.0.25) Whether it is there, a folder or a file, its size and when it last changed. */
    if (!there(url)) return refuse(ident, "No such file or folder.");
    id attrs = MSG(id, id, id *)(fm, sel("attributesOfItemAtPath:error:"), MSG(id)(url, sel("path")), (id *)0);
    put(d, "ok", yes(true));
    put(d, "dir", yes(isFolder(url)));
    put(d, "size", count(sizeOf(attrs)));
    put(d, "mtime", real(changedOf(attrs)));
  } else if (is(op, "read")) {
    id attrs = MSG(id, id, id *)(fm, sel("attributesOfItemAtPath:error:"), MSG(id)(url, sel("path")), (id *)0);
    long long size = attrs ? sizeOf(attrs) : -1;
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
  } else if (is(op, "get")) {
    /* (0.0.25) Bytes of a file of any kind, from at, at most max (4 MB a time), in base64: for the shell. */
    if (!there(url)) return refuse(ident, "No such file.");
    if (isFolder(url)) return refuse(ident, "A folder, not a file.");
    id data = MSG(id, id, unsigned long, id *)(class("NSData"), sel("dataWithContentsOfURL:options:error:"), url, 1 /* mapped if safe */, &error);
    if (!data) return refuse(ident, "It couldn't be read.");
    unsigned long length = MSG(unsigned long)(data, sel("length"));
    long long at = numberAt(ask, "at", 0), most = numberAt(ask, "max", 2 * 1024 * 1024);
    if (at < 0) at = 0;
    if (most < 0 || most > 4 * 1024 * 1024) most = 4 * 1024 * 1024;
    unsigned long from = (unsigned long)at > length ? length : (unsigned long)at;
    unsigned long take = length - from < (unsigned long)most ? length - from : (unsigned long)most;
    id piece = MSG(id, Range)(data, sel("subdataWithRange:"), (Range){from, take});
    put(d, "ok", yes(true));
    put(d, "data", MSG(id, unsigned long)(piece, sel("base64EncodedStringWithOptions:"), 0));
    put(d, "size", count((long long)length));
    put(d, "at", count((long long)from));
    put(d, "count", count((long long)take));
  } else if (is(op, "mkdir")) {
    /* (0.0.25) A folder in Downloads, and the folders it goes in. */
    if (MSG(unsigned long)(parts, sel("count")) < 2) {
      put(d, "ok", yes(true));
      put(d, "text", string("Downloads is there."));
    } else {
      id near = url;
      while (!there(near)) near = MSG(id)(near, sel("URLByDeletingLastPathComponent"));
      if (!isFolder(near)) return refuse(ident, "A file has that name there.");
      bool ok = MSG(bool, id, bool, id, id *)(fm, sel("createDirectoryAtURL:withIntermediateDirectories:attributes:error:"), url, true, (id)0, &error);
      if (!ok) return refuse(ident, "It couldn't be made.");
      put(d, "ok", yes(true));
      put(d, "text", join(string("Made on the phone: "), path));
    }
  } else if (is(op, "write")) {
    id text = said(ask, "text");
    if (!text) text = string("");
    if (MSG(unsigned long)(parts, sel("count")) < 2) return refuse(ident, "Name a file in Downloads.");
    if (isFolder(url)) return refuse(ident, "A folder has that name there: it was left as it is.");
    MSG(bool, id, bool, id, id *)(fm, sel("createDirectoryAtURL:withIntermediateDirectories:attributes:error:"), MSG(id)(url, sel("URLByDeletingLastPathComponent")), true, (id)0, (id *)0);
    bool ok;
    bool append = false;
    if (yesFor(ask, "append", &append) && append && there(url)) {
      /* (0.0.25) Added at its end (the shell's >>). */
      id handle = MSG(id, id, id *)(class("NSFileHandle"), sel("fileHandleForWritingToURL:error:"), url, &error);
      unsigned long long end = 0;
      ok = handle && MSG(bool, unsigned long long *, id *)(handle, sel("seekToEndReturningOffset:error:"), &end, &error)
           && MSG(bool, id, id *)(handle, sel("writeData:error:"), MSG(id, unsigned long)(text, sel("dataUsingEncoding:"), 4), &error);
      if (handle) MSG(bool, id *)(handle, sel("closeAndReturnError:"), (id *)0);
    } else {
      ok = MSG(bool, id, bool, unsigned long, id *)(text, sel("writeToURL:atomically:encoding:error:"), url, true, 4, &error);
    }
    put(d, "ok", yes(ok));
    put(d, "text", ok ? join(string("Written on the phone: "), path) : string("It couldn't be written."));
  } else if (is(op, "put")) {
    /* One part of a file sent from the computer (0.0.24), or written by the shell (0.0.25): its bytes, from base64,
       at the end of the file being put together beside it (".<name>.part", started afresh by the first part, or, with
       append, from a copy of the file there); after the last, the whole is checked against its size (none given:
       not checked) and put in its place, replacing any file there. */
    bool folderThere = false;
    if (MSG(unsigned long)(parts, sel("count")) < 2) return refuse(ident, "Name a file in Downloads.");
    if (MSG(bool, id, bool *)(fm, sel("fileExistsAtPath:isDirectory:"), MSG(id)(url, sel("path")), &folderThere) && folderThere)
      return refuse(ident, "A folder has that name there: it was left as it is.");
    id given = said(ask, "data");
    id bytes = given ? MSG(id, id, unsigned long)(MSG(id)(class("NSData"), sel("alloc")), sel("initWithBase64EncodedString:options:"), given, 0) : 0;
    if (!bytes) return refuse(ident, "That part didn't come whole (not base64).");
    long long part = numberAt(ask, "part", 0), total = numberAt(ask, "parts", 1), size = numberAt(ask, "size", -1);
    bool append = false;
    yesFor(ask, "append", &append);
    id folder = MSG(id)(url, sel("URLByDeletingLastPathComponent"));
    id name = join(join(string("."), MSG(id)(url, sel("lastPathComponent"))), string(".part"));
    id partial = MSG(id, id)(folder, sel("URLByAppendingPathComponent:"), name);
    MSG(bool, id, bool, id, id *)(fm, sel("createDirectoryAtURL:withIntermediateDirectories:attributes:error:"), folder, true, (id)0, (id *)0);
    bool ok;
    if (part <= 0 && !(append && there(url))) {
      ok = MSG(bool, id, unsigned long, id *)(bytes, sel("writeToURL:options:error:"), partial, 1 /* atomically */, &error);
    } else {
      if (part <= 0) {
        MSG(bool, id, id *)(fm, sel("removeItemAtURL:error:"), partial, (id *)0);
        if (!MSG(bool, id, id, id *)(fm, sel("copyItemAtURL:toURL:error:"), url, partial, &error)) {
          release(bytes);
          return refuse(ident, "It couldn't be added to.");
        }
      } else if (!there(partial)) {
        release(bytes);
        return refuse(ident, "A part came without the ones before it: send it again from the start.");
      }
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
      long long got = attrs ? sizeOf(attrs) : -1;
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

/*
 * (0.0.25) move and copy {from, to}: a file or a folder to a path in Downloads (moved only from Downloads; copied from
 * PocketGod's folder too), replacing a file there, never a folder; never into itself. trash {path}: a file or a
 * folder in Downloads moved to PocketGod's Trash (its own folder, beside Downloads: "Trash", a number added to a name
 * taken), never deleted.
 */
static void twoPaths(id ident, id op, id ask) {
  bool move = is(op, "move");
  const char *why = 0;
  id fromParts = 0, toParts = 0;
  id from = where(said(ask, "from"), move, &fromParts, 0, &why);
  if (!from) return refuse(ident, why);
  id to = where(said(ask, "to"), true, &toParts, 0, &why);
  if (!to) return refuse(ident, why);
  if (MSG(unsigned long)(fromParts, sel("count")) < 2) return refuse(ident, "Name a file or a folder in it, not the folder itself.");
  if (MSG(unsigned long)(toParts, sel("count")) < 2) return refuse(ident, "Name where it goes, in Downloads or Apps.");
  if (!there(from)) return refuse(ident, "No such file or folder.");
  if (!isFolder(MSG(id)(to, sel("URLByDeletingLastPathComponent")))) return refuse(ident, "The folder it goes in isn't there.");
  if (isFolder(to)) return refuse(ident, "A folder has that name there: it was left as it is.");
  id a = followed(from), b = MSG(id)(MSG(id)(MSG(id)(to, sel("URLByDeletingLastPathComponent")), sel("URLByResolvingSymlinksInPath")), sel("path"));
  b = join(join(b, string("/")), MSG(id)(to, sel("lastPathComponent")));
  if (MSG(bool, id)(b, sel("isEqualToString:"), a) || MSG(bool, id)(b, sel("hasPrefix:"), join(a, string("/"))))
    return refuse(ident, "It can't go into itself.");
  id fm = fileManager();
  id error = 0;
  MSG(bool, id, id *)(fm, sel("removeItemAtURL:error:"), to, (id *)0);
  bool ok = MSG(bool, id, id, id *)(fm, sel(move ? "moveItemAtURL:toURL:error:" : "copyItemAtURL:toURL:error:"), from, to, &error);
  if (!ok) return refuse(ident, move ? "It couldn't be moved." : "It couldn't be copied.");
  id d = dict();
  put(d, "ok", yes(true));
  put(d, "text", join(string(move ? "Moved on the phone: " : "Copied on the phone: "), MSG(id, id)(toParts, sel("componentsJoinedByString:"), string("/"))));
  answer(ident, d);
}
static void trash(id ident, id ask) {
  const char *why = 0;
  id parts = 0;
  id url = where(said(ask, "path"), true, &parts, 0, &why);
  if (!url) return refuse(ident, why);
  if (MSG(unsigned long)(parts, sel("count")) < 2) return refuse(ident, "That folder stays where it is.");
  if (!there(url)) return refuse(ident, "No such file or folder.");
  id fm = fileManager();
  id bin = MSG(id, id)(ownFolder(), sel("URLByAppendingPathComponent:"), string("Trash"));
  MSG(bool, id, bool, id, id *)(fm, sel("createDirectoryAtURL:withIntermediateDirectories:attributes:error:"), bin, true, (id)0, (id *)0);
  id name = MSG(id)(url, sel("lastPathComponent"));
  id stem = MSG(id)(name, sel("stringByDeletingPathExtension")), ext = MSG(id)(name, sel("pathExtension"));
  id to = MSG(id, id)(bin, sel("URLByAppendingPathComponent:"), name);
  for (int n = 2; there(to) && n < 1000; n++) {
    id other = join(join(stem, string(" ")), numberText(n, 0));
    if (MSG(unsigned long)(ext, sel("length"))) other = join(join(other, string(".")), ext);
    to = MSG(id, id)(bin, sel("URLByAppendingPathComponent:"), other);
  }
  id error = 0;
  if (!MSG(bool, id, id, id *)(fm, sel("moveItemAtURL:toURL:error:"), url, to, &error)) return refuse(ident, "It couldn't be moved to the Trash.");
  id d = dict();
  put(d, "ok", yes(true));
  put(d, "text", join(string("Moved to PocketGod \u203a Trash: "), MSG(id)(to, sel("lastPathComponent"))));
  answer(ident, d);
}

/* -- The phone itself (0.0.25) ------------------------------------------------------------------------------------ */

/*
 * What agents may use on the phone besides its files, as the page asks for it once the user lets each one (the
 * page asks first, where its settings say Ask): where the phone is, its senses, a web request it makes itself, a
 * notification, and something opened. Each answers as the files do, pgFiles(id, answer):
 *
 *   locate {}        {lat, lon, accuracy, altitude, altitudeAccuracy, speed, course, at}: CoreLocation, once (iOS
 *                    asks the user the first time: Info.plist's NSLocationWhenInUseUsageDescription); 30 s at most
 *   sense {}         {motion: {gravity, acceleration, rotation}, heading: {magnetic, true, accuracy}, pressure: {kPa,
 *                    relativeAltitude}, battery: {level, state, lowPower}, storage: {free, total}, device: {model,
 *                    system}, thermal, missing: [...]}: what the phone can tell within a second
 *   fetch {url, method, headers, body, save, max}  a web request made by the phone (NSURLSession: its own Wi-Fi or
 *                    mobile data, its local network too: NSLocalNetworkUsageDescription, NSAllowsArbitraryLoads for
 *                    http): {status, statusText, url, headers, size, data: the first max bytes in base64, cut}; or,
 *                    with save ("Downloads/<name>"), the whole kept there (100 MB at most): {saved, size}
 *   notify {title, text, after}  a notification, now or after that many seconds (UserNotifications; iOS asks the
 *                    user the first time); shown while PocketGod is open too
 *   open {url} or {path}  a link, to the app the phone has for it; a file in PocketGod's folder, with the share list
 *                    (UIActivityViewController), where the user picks the app to open it in
 *
 * The camera and the microphone are the page's own (getUserMedia, in its sheets): granted here to the page's address
 * alone (capture, below), and played in place (allowsInlineMediaPlayback).
 */

/* CLLocationCoordinate2D (two doubles, returned in registers on 64-bit ARM). */
typedef struct {
  double latitude, longitude;
} Coord;

/* A block that captures nothing, laid out as the compiler lays one out (a global one: never copied, never freed), for
   the few calls that take one: what it does is at invoke. */
struct descriptor {
  unsigned long reserved, size;
};
struct global {
  void *isa;
  int32_t flags, reserved;
  void *invoke;
  struct descriptor *descriptor;
};
static struct descriptor globalSize_ = {0, sizeof(struct global)};
#define GLOBAL_BLOCK(fn) {(void *)_NSConcreteGlobalBlock, 1 << 28 /* BLOCK_IS_GLOBAL */, 0, (void *)(fn), &globalSize_}

static id waiting(id *slot, id ident) {
  if (*slot) release(*slot);
  *slot = retain(ident);
  return ident;
}
static void answerOnce(id *slot, id body) {
  id ident = *slot;
  if (!ident) return;
  *slot = 0;
  answer(ident, body);
  release(ident);
}
static void refuseOnce(id *slot, const char *why) {
  id d = dict();
  put(d, "ok", yes(false));
  put(d, "text", string(why));
  answerOnce(slot, d);
}
static void later(const char *what, double seconds) {
  MSG(void, SEL, id, double)(delegate_, sel("performSelector:withObject:afterDelay:"), sel(what), (id)0, seconds);
}
static void notLater(const char *what) {
  MSG(void, id, SEL, id)(class("NSObject"), sel("cancelPreviousPerformRequestsWithTarget:selector:object:"), delegate_, sel(what), (id)0);
}

/* -- where the phone is, and its compass */

static id places_;              /* (CLLocationManager: where the phone is, and which way it points) */
static id placeAsk_, senseAsk_;  /* the page's requests waiting for a place, and for the senses */
static id heading_, pressure_;  /* what the compass and the barometer last said, as the senses are gathered */
static id altimeter_;
static id places(void) {
  if (!places_) {
    places_ = MSG(id)(MSG(id)((id)&OBJC_CLASS_$_CLLocationManager, sel("alloc")), sel("init"));
    MSG(void, id)(places_, sel("setDelegate:"), delegate_);
    MSG(void, double)(places_, sel("setDesiredAccuracy:"), -1.0 /* kCLLocationAccuracyBest */);
  }
  return places_;
}
#define PLACE_OFF "Location is off for PocketGod: let it in the phone's Settings, under PocketGod, Location."
static void locate(id ident) {
  if (placeAsk_) return refuse(ident, "The phone is already finding where it is: ask again in a moment.");
  id m = places();
  int status = MSG(int)(m, sel("authorizationStatus"));
  if (status == 1 || status == 2) return refuse(ident, PLACE_OFF);
  waiting(&placeAsk_, ident);
  later("placeLate", 30.0);
  sayC("where the phone is: asked of CoreLocation");
  if (status == 0) MSG(void)(m, sel("requestWhenInUseAuthorization"));     /* (the rest once the user answers) */
  else MSG(void)(m, sel("requestLocation"));
}
static void placeDone(id body) {
  notLater("placeLate");
  answerOnce(&placeAsk_, body);
}
static void placeRefused(const char *why) {
  notLater("placeLate");
  refuseOnce(&placeAsk_, why);
}
/* CLLocationManagerDelegate locationManagerDidChangeAuthorization: — iOS's question answered. */
static void placeLet(id self, SEL cmd, id manager) {
  (void)self, (void)cmd;
  if (!placeAsk_) return;
  int status = MSG(int)(manager, sel("authorizationStatus"));
  if (status == 0) return;
  if (status == 1 || status == 2) return placeRefused(PLACE_OFF);
  MSG(void)(manager, sel("requestLocation"));
}
/* locationManager:didUpdateLocations: — the newest place. */
static void placeFound(id self, SEL cmd, id manager, id locations) {
  (void)self, (void)cmd, (void)manager;
  id where = locations ? MSG(id)(locations, sel("lastObject")) : 0;
  if (!where || !placeAsk_) return;
  Coord c = MSG(Coord)(where, sel("coordinate"));
  id d = dict();
  put(d, "ok", yes(true));
  put(d, "lat", real(c.latitude));
  put(d, "lon", real(c.longitude));
  put(d, "accuracy", real(MSG(double)(where, sel("horizontalAccuracy"))));
  put(d, "altitude", real(MSG(double)(where, sel("altitude"))));
  put(d, "altitudeAccuracy", real(MSG(double)(where, sel("verticalAccuracy"))));
  put(d, "speed", real(MSG(double)(where, sel("speed"))));
  put(d, "course", real(MSG(double)(where, sel("course"))));
  put(d, "at", real(MSG(double)(MSG(id)(where, sel("timestamp")), sel("timeIntervalSince1970")) * 1000.0));
  sayC("where the phone is: found");
  placeDone(d);
}
/* locationManager:didFailWithError: — no place (kCLErrorDenied 1: not let; else: none to be had in time). */
static void placeFailed(id self, SEL cmd, id manager, id error) {
  (void)self, (void)cmd, (void)manager;
  long code = error ? MSG(long)(error, sel("code")) : 0;
  placeRefused(code == 1 ? PLACE_OFF : "The phone couldn't tell where it is (no signal it could use).");
}
static void placeLate(id self, SEL cmd) {
  (void)self, (void)cmd;
  if (places_) MSG(void)(places_, sel("stopUpdatingLocation"));
  refuseOnce(&placeAsk_, "The phone couldn't tell where it is within 30 s (indoors, or no signal?).");
}
/* locationManager:didUpdateHeading: — which way the phone points, once: then the compass is let go. */
static void headed(id self, SEL cmd, id manager, id heading) {
  (void)self, (void)cmd;
  if (!heading) return;
  id h = dict();
  put(h, "magnetic", real(MSG(double)(heading, sel("magneticHeading"))));
  put(h, "true", real(MSG(double)(heading, sel("trueHeading"))));
  put(h, "accuracy", real(MSG(double)(heading, sel("headingAccuracy"))));
  if (heading_) release(heading_);
  heading_ = retain(h);
  MSG(void)(manager, sel("stopUpdatingHeading"));
}

/* -- its senses */

/* CMAltimeter's handler (on the main queue): the air's pressure (kPa) and the altitude gained since reading began. */
static void pressed(struct global *b, id data, id error) {
  (void)b;
  if (error || !data) return;
  id p = dict();
  put(p, "kPa", MSG(id)(data, sel("pressure")));
  put(p, "relativeAltitude", MSG(id)(data, sel("relativeAltitude")));
  if (pressure_) release(pressure_);
  pressure_ = retain(p);
}
static struct global pressedBlock_ = GLOBAL_BLOCK(pressed);
/* (0.0.26) Steps since midnight (CMPedometer: its handler runs on a queue of CoreMotion's own, so the reading is handed
   to the main thread). (0.0.27: its steps alone, as Android counts them: no distance, floors or what it is doing.) */
static id steps_, pedometer_, senseMissing_;
static void stepsCounted(struct global *b, id data, id error) {
  (void)b;
  if (error || !data) return;
  MSG(void, SEL, id, bool)(delegate_, sel("performSelectorOnMainThread:withObject:waitUntilDone:"), sel("stepsGot:"), data, false);
}
static struct global stepsBlock_ = GLOBAL_BLOCK(stepsCounted);
static void stepsGot(id self, SEL cmd, id data) {
  (void)self, (void)cmd;
  id s = dict();
  put(s, "steps", MSG(id)(data, sel("numberOfSteps")));
  put(s, "since", string("midnight"));
  if (steps_) release(steps_);
  steps_ = retain(s);
}
static void stepsAsk(id missing) {
  id ped = (id)objc_getClass("CMPedometer");
  long allowed = ped ? MSG(long)(ped, sel("authorizationStatus")) : 1;
  if (!ped || !MSG(bool)(ped, sel("isStepCountingAvailable"))) { MSG(void, id)(missing, sel("addObject:"), string("steps (no step counter)")); return; }
  if (allowed == 1 || allowed == 2) { MSG(void, id)(missing, sel("addObject:"), string("steps (let PocketGod use Motion & Fitness in the phone's Settings, under PocketGod)")); return; }
  if (allowed == 0) MSG(void, id)(missing, sel("addObject:"), string("steps (the phone is asking about Motion & Fitness now: answer it, then ask again)"));
  id start = MSG(id, id)(MSG(id)(class("NSCalendar"), sel("currentCalendar")), sel("startOfDayForDate:"), MSG(id)(class("NSDate"), sel("date")));
  if (!pedometer_) pedometer_ = MSG(id)(MSG(id)(ped, sel("alloc")), sel("init"));
  MSG(void, id, id, void *)(pedometer_, sel("queryPedometerDataFromDate:toDate:withHandler:"), start, MSG(id)(class("NSDate"), sel("date")), &stepsBlock_);
}
/* (0.0.27) The phone's free memory (host_statistics64: free and inactive pages, as Android counts what is available), or -1. */
static long long freeMemory(void) {
  void *(*self)(void) = (void *(*)(void))dlsym(RTLD_DEFAULT, "mach_host_self");
  int (*stats)(void *, int, int *, unsigned int *) = (int (*)(void *, int, int *, unsigned int *))dlsym(RTLD_DEFAULT, "host_statistics64");
  if (!self || !stats) return -1;
  int v[64] = {0};
  unsigned int n = 38;                       /* HOST_VM_INFO64_COUNT */
  if (stats(self(), 4 /* HOST_VM_INFO64 */, v, &n) != 0) return -1;
  long long page = 0;
  unsigned long size = sizeof page;
  if (sysctlbyname("hw.pagesize", &page, &size, 0, 0) != 0 || page <= 0) page = 16384;
  return ((long long)(unsigned int)v[0] + (unsigned int)v[2]) * page;   /* free_count, inactive_count */
}
/* (0.0.27) The ambient light sensor in lux, through IOKit's HID event system (its private calls, which TrollStore's
   entitlements open: ios/trollstore-build.entitlements), or -1. */
#define IOKIT_PATH "/System/Library/Frameworks/IOKit.framework/IOKit"
static double ambientLight(void) {
  if (!dlopen(IOKIT_PATH, RTLD_LAZY)) return -1;
  id (*create)(id) = (id (*)(id))dlsym(RTLD_DEFAULT, "IOHIDEventSystemClientCreate");
  void (*match)(id, id) = (void (*)(id, id))dlsym(RTLD_DEFAULT, "IOHIDEventSystemClientSetMatching");
  id (*services)(id) = (id (*)(id))dlsym(RTLD_DEFAULT, "IOHIDEventSystemClientCopyServices");
  id (*copyEvent)(id, long long, int, long long) = (id (*)(id, long long, int, long long))dlsym(RTLD_DEFAULT, "IOHIDServiceClientCopyEvent");
  double (*value)(id, int) = (double (*)(id, int))dlsym(RTLD_DEFAULT, "IOHIDEventGetFloatValue");
  if (!create || !match || !services || !copyEvent || !value) return -1;
  id client = create(0);
  if (!client) return -1;
  id m = dict();
  put(m, "PrimaryUsagePage", count(0xff00));
  put(m, "PrimaryUsage", count(4));
  match(client, m);
  id list = services(client);
  double lux = -1;
  unsigned long n = list ? MSG(unsigned long)(list, sel("count")) : 0;
  for (unsigned long i = 0; i < n && lux < 0; i++) {
    id e = copyEvent(MSG(id, unsigned long)(list, sel("objectAtIndex:"), i), 12 /* ambient light */, 0, 0);
    if (!e) continue;
    lux = value(e, 12 << 16);
    release(e);
  }
  if (list) release(list);
  release(client);
  return lux;
}
static void sense(id ident) {
  if (senseAsk_) return refuse(ident, "The phone is already reading its sensors: ask again in a moment.");
  waiting(&senseAsk_, ident);
  if (heading_) release(heading_);
  if (pressure_) release(pressure_);
  heading_ = pressure_ = 0;
  if (senseMissing_) release(senseMissing_);
  if (steps_) release(steps_);
  steps_ = 0;
  senseMissing_ = retain(MSG(id)(class("NSMutableArray"), sel("array")));
  stepsAsk(senseMissing_);
  MSG(void, bool)(MSG(id)(class("UIDevice"), sel("currentDevice")), sel("setBatteryMonitoringEnabled:"), true);
  MSG(void, bool)(MSG(id)(class("UIDevice"), sel("currentDevice")), sel("setProximityMonitoringEnabled:"), true);
  if (MSG(bool)((id)&OBJC_CLASS_$_CLLocationManager, sel("headingAvailable"))) MSG(void)(places(), sel("startUpdatingHeading"));
  id altimeter = (id)&OBJC_CLASS_$_CMAltimeter;
  if (MSG(bool)(altimeter, sel("isRelativeAltitudeAvailable"))) {
    if (!altimeter_) altimeter_ = MSG(id)(MSG(id)(altimeter, sel("alloc")), sel("init"));
    MSG(void, id, void *)(altimeter_, sel("startRelativeAltitudeUpdatesToQueue:withHandler:"), MSG(id)(class("NSOperationQueue"), sel("mainQueue")), &pressedBlock_);
  }
  later("sensed", 1.2);
}
static id triple(Triple t) {
  id a = MSG(id)(class("NSMutableArray"), sel("array"));
  MSG(void, id)(a, sel("addObject:"), real(t.x));
  MSG(void, id)(a, sel("addObject:"), real(t.y));
  MSG(void, id)(a, sel("addObject:"), real(t.z));
  return a;
}
static void sensed(id self, SEL cmd) {
  (void)self, (void)cmd;
  if (!senseAsk_) return;
  if (places_) MSG(void)(places_, sel("stopUpdatingHeading"));
  if (altimeter_) MSG(void)(altimeter_, sel("stopRelativeAltitudeUpdates"));
  id d = dict(), missing = MSG(id)(class("NSMutableArray"), sel("array"));
  put(d, "ok", yes(true));
  if (senseMissing_) MSG(void, id)(missing, sel("addObjectsFromArray:"), senseMissing_);
  if (steps_) put(d, "steps", steps_);
  id reading = motion_ ? MSG(id)(motion_, sel("deviceMotion")) : 0;
  if (reading) {
    id m = dict();
    put(m, "gravity", triple(MSG(Triple)(reading, sel("gravity"))));
    put(m, "acceleration", triple(MSG(Triple)(reading, sel("userAcceleration"))));
    put(m, "rotation", triple(MSG(Triple)(reading, sel("rotationRate"))));
    put(d, "motion", m);
  } else MSG(void, id)(missing, sel("addObject:"), string("motion (read only while PocketGod shows, its motion on)"));
  if (heading_) put(d, "heading", heading_); else MSG(void, id)(missing, sel("addObject:"), string("compass"));
  if (pressure_) put(d, "pressure", pressure_); else MSG(void, id)(missing, sel("addObject:"), string("barometer"));
  id device = MSG(id)(class("UIDevice"), sel("currentDevice"));
  float level = MSG(float)(device, sel("batteryLevel"));
  long state = MSG(long)(device, sel("batteryState"));
  id process = MSG(id)(class("NSProcessInfo"), sel("processInfo"));
  id battery = dict();
  put(battery, "level", real(level));
  put(battery, "state", string(state == 2 ? "charging" : state == 3 ? "full" : state == 1 ? "on battery" : "unknown"));
  put(battery, "lowPower", yes(MSG(bool)(process, sel("isLowPowerModeEnabled"))));
  put(d, "battery", battery);
  id docs = ownFolder();
  id room = docs ? MSG(id, id, id *)(fileManager(), sel("attributesOfFileSystemForPath:error:"), MSG(id)(docs, sel("path")), (id *)0) : 0;
  if (room) {
    id s = dict();
    put(s, "free", MSG(id, id)(room, sel("objectForKey:"), string("NSFileSystemFreeSize")));
    put(s, "total", MSG(id, id)(room, sel("objectForKey:"), string("NSFileSystemSize")));
    put(d, "storage", s);
  }
  char machine[64] = {0};
  unsigned long size = sizeof machine - 1;
  id model = sysctlbyname("hw.machine", machine, &size, 0, 0) == 0 ? string(machine) : MSG(id)(device, sel("model"));
  id dev = dict();
  put(dev, "model", model);
  put(dev, "system", join(string("iOS "), MSG(id)(device, sel("systemVersion"))));
  put(d, "device", dev);
  id memory = dict();
  put(memory, "total", count((long long)MSG(unsigned long long)(process, sel("physicalMemory"))));
  long long free = freeMemory();
  if (free >= 0) put(memory, "free", count(free));
  unsigned long (*avail)(void) = (unsigned long (*)(void))dlsym(RTLD_DEFAULT, "os_proc_available_memory");
  if (avail) put(memory, "app", count((long long)avail()));
  put(d, "memory", memory);
  /* (0.0.27) proximity (UIDevice: on since the senses were asked for), and light (IOKit's ambient light sensor) */
  if (MSG(bool)(device, sel("isProximityMonitoringEnabled"))) {
    id near = dict();
    put(near, "near", yes(MSG(bool)(device, sel("proximityState"))));
    put(d, "proximity", near);
    MSG(void, bool)(device, sel("setProximityMonitoringEnabled:"), false);
  } else MSG(void, id)(missing, sel("addObject:"), string("proximity (no proximity sensor)"));
  double lux = ambientLight();
  if (lux >= 0) {
    id l = dict();
    put(l, "lux", real(lux));
    put(d, "light", l);
  } else MSG(void, id)(missing, sel("addObject:"), string("light (the light sensor didn't answer PocketGod)"));
  long heat = MSG(long)(process, sel("thermalState"));
  put(d, "thermal", string(heat == 1 ? "fair" : heat == 2 ? "serious" : heat == 3 ? "critical" : "nominal"));
  put(d, "missing", missing);
  answerOnce(&senseAsk_, d);
}

/* -- (0.0.26) its network, the Bluetooth devices around it, an NFC tag: each framework loaded the first time it is
   asked for (dlopen: iOS's own, in its shared cache), so the app starts without them and works where one is missing */

static bool framework(const char *path) { return dlopen(path, RTLD_LAZY) != 0; }
static bool starts(const char *s, const char *with) {
  while (*with) if (*s++ != *with++) return false;
  return true;
}
static const char *kindOf(const char *name) {
  if (starts(name, "en0")) return "Wi-Fi";
  if (starts(name, "pdp_ip")) return "mobile data";
  if (starts(name, "utun") || starts(name, "ipsec")) return "tunnel";   /* (a VPN once it has an address of its own) */
  if (starts(name, "bridge") || starts(name, "ap")) return "hotspot";
  if (starts(name, "awdl") || starts(name, "llw")) return "AirDrop";
  if (starts(name, "en")) return "wired or USB";
  return 0;
}
/* How many leading bits a netmask has (its bytes past sa_len count as 0: Darwin keeps a mask that short). */
static long prefixOf(struct sockaddr *mask, int family) {
  if (!mask) return -1;
  int at = family == 30 ? 8 : 4, n = family == 30 ? 16 : 4, have = (int)mask->sa_len - at, bits = 0;
  const uint8_t *b = (const uint8_t *)mask + at;
  for (int i = 0; i < n; i++) {
    uint8_t v = i < have ? b[i] : 0;
    for (int k = 7; k >= 0; k--) {
      if (!(v & (1 << k))) return bits;
      bits++;
    }
  }
  return bits;
}
/* An address as text; a link-local one carries its interface's number in its third and fourth bytes here, which
   ifconfig clears, and so does this. Whether it is link-local in *local. */
static bool shownAddress(int family, const uint8_t *raw, char *out, uint32_t size, bool *local) {
  uint8_t bytes[16];
  int n = family == 2 ? 4 : 16;
  for (int i = 0; i < n; i++) bytes[i] = raw[i];
  *local = family == 30 && bytes[0] == 0xfe && (bytes[1] & 0xc0) == 0x80;
  if (*local) bytes[2] = bytes[3] = 0;
  return inet_ntop(family, bytes, out, size) != 0;
}
static id textIn(const void *bytes, unsigned long n, unsigned long encoding) {
  id s = MSG(id, const void *, unsigned long, unsigned long)(MSG(id)(class("NSString"), sel("alloc")), sel("initWithBytes:length:encoding:"), bytes, n, encoding);
  return s ? MSG(id)(s, sel("autorelease")) : 0;
}
static id text(const void *bytes, unsigned long n) { return textIn(bytes, n, 4 /* UTF-8 */); }
/* Bytes as hex; a maker's data as its company (two bytes, low first) and then the rest. */
static id hexOf(id data, bool maker, unsigned long most) {
  if (!data) return 0;
  unsigned long n = MSG(unsigned long)(data, sel("length"));
  const uint8_t *b = MSG(const void *)(data, sel("bytes"));
  if (!b) return 0;
  char out[600];
  const char *H = "0123456789ABCDEF";
  int k = 0;
  unsigned long i = 0;
  if (maker && n >= 2) {
    out[k++] = '0'; out[k++] = 'x';
    out[k++] = H[b[1] >> 4]; out[k++] = H[b[1] & 15]; out[k++] = H[b[0] >> 4]; out[k++] = H[b[0] & 15];
    out[k++] = ' ';
    i = 2;
  }
  for (; i < n && i < most && k < (int)sizeof out - 4; i++) { out[k++] = H[b[i] >> 4]; out[k++] = H[b[i] & 15]; }
  if (n > most && k < (int)sizeof out - 4) { out[k++] = '.'; out[k++] = '.'; out[k++] = '.'; }
  out[k] = 0;
  return string(out);
}
static id item(id d, const char *key) { return d ? MSG(id, id)(d, sel("objectForKey:"), string(key)) : 0; }
#define SC_PATH "/System/Library/Frameworks/SystemConfiguration.framework/SystemConfiguration"
#define CT_PATH "/System/Library/Frameworks/CoreTelephony.framework/CoreTelephony"
#define BT_PATH "/System/Library/Frameworks/CoreBluetooth.framework/CoreBluetooth"
#define NFC_PATH "/System/Library/Frameworks/CoreNFC.framework/CoreNFC"

/* (0.0.27) What Android also says: the connection in use (Network.framework's path: its kind, its interface, whether
   it costs; the DNS servers, libresolv), the Wi-Fi it is on with its signal and channel, and the Wi-Fi networks around it
   (MobileWiFi, iOS's own: a scan, which TrollStore's entitlement com.apple.wifi.manager-access opens). */
#define NW_PATH "/System/Library/Frameworks/Network.framework/Network"
#define WIFI_PATH "/System/Library/PrivateFrameworks/MobileWiFi.framework/MobileWiFi"
#define RESOLV_PATH "/usr/lib/libresolv.9.dylib"
static id netAsk_, nearby_, path_, wifiManager_, wifiDevice_;
static bool scanning_;
static id ifName_;
static bool nameOne(struct global *b, id interface) {
  (void)b;
  const char *(*name)(id) = (const char *(*)(id))dlsym(RTLD_DEFAULT, "nw_interface_get_name");
  if (name && interface && !ifName_) ifName_ = retain(string(name(interface)));
  return false;                               /* (the first, the one in use) */
}
static struct global nameBlock_ = GLOBAL_BLOCK(nameOne);
static void pathNow(struct global *b, id path) {
  (void)b;
  int (*status)(id) = (int (*)(id))dlsym(RTLD_DEFAULT, "nw_path_get_status");
  bool (*costs)(id) = (bool (*)(id))dlsym(RTLD_DEFAULT, "nw_path_is_expensive");
  bool (*uses)(id, int) = (bool (*)(id, int))dlsym(RTLD_DEFAULT, "nw_path_uses_interface_type");
  void (*each)(id, void *) = (void (*)(id, void *))dlsym(RTLD_DEFAULT, "nw_path_enumerate_interfaces");
  if (!status || !costs || !uses || !each) return;
  id a = dict();
  if (status(path) != 1 /* satisfied */) put(a, "kind", string("none"));
  else {
    if (ifName_) release(ifName_);
    ifName_ = 0;
    each(path, &nameBlock_);
    bool vpn = ifName_ && (starts(MSG(const char *)(ifName_, sel("UTF8String")), "utun") || starts(MSG(const char *)(ifName_, sel("UTF8String")), "ipsec"));
    put(a, "kind", string(vpn ? "VPN" : uses(path, 1) ? "Wi-Fi" : uses(path, 2) ? "mobile data" : uses(path, 3) ? "wired" : "other"));
    if (ifName_) put(a, "interface", ifName_);
    put(a, "metered", yes(costs(path)));
  }
  if (path_) release(path_);
  path_ = retain(a);
}
static struct global pathBlock_ = GLOBAL_BLOCK(pathNow);
static void watchPath(void) {
  static id monitor;
  if (monitor || !dlopen(NW_PATH, RTLD_LAZY)) return;
  id (*create)(void) = (id (*)(void))dlsym(RTLD_DEFAULT, "nw_path_monitor_create");
  void (*handler)(id, void *) = (void (*)(id, void *))dlsym(RTLD_DEFAULT, "nw_path_monitor_set_update_handler");
  void (*queue)(id, void *) = (void (*)(id, void *))dlsym(RTLD_DEFAULT, "nw_path_monitor_set_queue");
  void (*start)(id) = (void (*)(id))dlsym(RTLD_DEFAULT, "nw_path_monitor_start");
  void *mainQueue = dlsym(RTLD_DEFAULT, "_dispatch_main_q");
  if (!create || !handler || !queue || !start || !mainQueue) return;
  monitor = create();
  handler(monitor, &pathBlock_);
  queue(monitor, mainQueue);
  start(monitor);
}
static id dnsServers(void) {
  id list = MSG(id)(class("NSMutableArray"), sel("array"));
  if (!dlopen(RESOLV_PATH, RTLD_LAZY)) return list;
  int (*init)(void *) = (int (*)(void *))dlsym(RTLD_DEFAULT, "res_9_ninit");
  int (*servers)(void *, void *, int) = (int (*)(void *, void *, int))dlsym(RTLD_DEFAULT, "res_9_getservers");
  void (*done)(void *) = (void (*)(void *))dlsym(RTLD_DEFAULT, "res_9_ndestroy");
  static uint8_t state[8192];
  static uint8_t got[8][128];
  if (!init || !servers || !done) return list;
  for (unsigned long i = 0; i < sizeof state; i++) state[i] = 0;
  if (init(state) != 0) return list;
  int n = servers(state, got, 8);
  for (int i = 0; i < n && i < 8; i++) {
    int family = got[i][1];
    char shown[64] = {0};
    bool local;
    if ((family == 2 || family == 30) && shownAddress(family, got[i] + (family == 2 ? 4 : 8), shown, sizeof shown, &local))
      MSG(void, id)(list, sel("addObject:"), string(shown));
  }
  done(state);
  return list;
}
static long frequencyOf(long channel) { return channel <= 0 ? 0 : channel <= 14 ? (channel == 14 ? 2484 : 2407 + 5 * channel) : 5000 + 5 * channel; }
static id wifiNet(id net, bool around) {
  id (*ssid)(id) = (id (*)(id))dlsym(RTLD_DEFAULT, "WiFiNetworkGetSSID");
  id (*prop)(id, id) = (id (*)(id, id))dlsym(RTLD_DEFAULT, "WiFiNetworkGetProperty");
  bool (*wep)(id) = (bool (*)(id))dlsym(RTLD_DEFAULT, "WiFiNetworkIsWEP");
  bool (*wpa)(id) = (bool (*)(id))dlsym(RTLD_DEFAULT, "WiFiNetworkIsWPA");
  bool (*eap)(id) = (bool (*)(id))dlsym(RTLD_DEFAULT, "WiFiNetworkIsEAP");
  if (!net || !ssid || !prop) return 0;
  id x = dict();
  id name = ssid(net);
  put(x, "ssid", name ? name : string(""));
  id bssid = prop(net, string("BSSID"));
  if (bssid) put(x, "bssid", bssid);
  id rssi = prop(net, string("RSSI"));
  if (rssi) put(x, "rssi", count(MSG(long)(rssi, sel("longValue"))));
  id channel = prop(net, string("CHANNEL"));
  long f = channel ? frequencyOf(MSG(long)(channel, sel("longValue"))) : 0;
  if (f) put(x, "frequency", count(f));
  if (around) put(x, "security", string(eap && eap(net) ? "WPA Enterprise" : wpa && wpa(net) ? "WPA" : wep && wep(net) ? "WEP" : "open"));
  return x;
}
static void scanned(id device, id networks, int error, void *context) {
  (void)device, (void)context;
  scanning_ = false;
  if (nearby_) release(nearby_);
  nearby_ = 0;
  if (!error && networks) {
    id list = MSG(id)(class("NSMutableArray"), sel("array"));
    unsigned long n = MSG(unsigned long)(networks, sel("count"));
    for (unsigned long i = 0; i < n; i++) {
      id x = wifiNet(MSG(id, unsigned long)(networks, sel("objectAtIndex:"), i), true);
      if (x) MSG(void, id)(list, sel("addObject:"), x);
    }
    nearby_ = retain(list);
  }
  if (netAsk_) {
    notLater("networkDone");
    later("networkDone", 0.05);
  }
}
static bool wifiReady(void) {
  if (wifiDevice_) return true;
  if (!dlopen(WIFI_PATH, RTLD_LAZY)) return false;
  id (*create)(id, int) = (id (*)(id, int))dlsym(RTLD_DEFAULT, "WiFiManagerClientCreate");
  id (*devices)(id) = (id (*)(id))dlsym(RTLD_DEFAULT, "WiFiManagerClientCopyDevices");
  void (*schedule)(id, id, id) = (void (*)(id, id, id))dlsym(RTLD_DEFAULT, "WiFiManagerClientScheduleWithRunLoop");
  id (*mainLoop)(void) = (id (*)(void))dlsym(RTLD_DEFAULT, "CFRunLoopGetMain");
  id *mode = (id *)dlsym(RTLD_DEFAULT, "kCFRunLoopDefaultMode");
  if (!create || !devices || !schedule || !mainLoop || !mode) return false;
  wifiManager_ = create(0, 0);
  if (!wifiManager_) return false;
  schedule(wifiManager_, mainLoop(), *mode);
  id list = devices(wifiManager_);
  if (list && MSG(unsigned long)(list, sel("count"))) wifiDevice_ = retain(MSG(id, unsigned long)(list, sel("objectAtIndex:"), 0));
  if (list) release(list);
  return wifiDevice_ != 0;
}
static void network(id ident) {
  if (netAsk_) return refuse(ident, "The phone is already reading its network: ask again in a moment.");
  waiting(&netAsk_, ident);
  watchPath();
  int (*scan)(id, id, void (*)(id, id, int, void *), void *) = (int (*)(id, id, void (*)(id, id, int, void *), void *))dlsym(RTLD_DEFAULT, "WiFiDeviceClientScanAsync");
  if (nearby_) release(nearby_);
  nearby_ = 0;
  if (!scanning_ && wifiReady() && scan && scan(wifiDevice_, dict(), scanned, 0) == 0) scanning_ = true;
  later("networkDone", scanning_ ? 6.0 : 0.6);   /* (a scan takes a few seconds; the path's first answer, a moment) */
}
static void networkDone(id self, SEL cmd) {
  (void)self, (void)cmd;
  if (!netAsk_) return;
  id d = dict(), order = MSG(id)(class("NSMutableArray"), sel("array")), byName = dict(), missing = MSG(id)(class("NSMutableArray"), sel("array"));
  put(d, "ok", yes(true));
  struct ifaddrs *list = 0;
  if (getifaddrs(&list) == 0) {
    for (struct ifaddrs *a = list; a; a = a->ifa_next) {
      if (!a->ifa_addr || !a->ifa_name) continue;
      int family = a->ifa_addr->sa_family;
      if ((family != 2 && family != 30) || (a->ifa_flags & 0x8 /* IFF_LOOPBACK */)) continue;
      char shown[64] = {0};
      bool local;
      if (!shownAddress(family, (const uint8_t *)a->ifa_addr + (family == 2 ? 4 : 8), shown, sizeof shown, &local)) continue;
      id name = string(a->ifa_name);
      id f = MSG(id, id)(byName, sel("objectForKey:"), name);
      if (!f) {
        f = dict();
        put(f, "name", name);
        const char *kind = kindOf(a->ifa_name);
        if (kind) put(f, "kind", string(kind));
        put(f, "up", yes(a->ifa_flags & 0x1));
        put(f, "addresses", MSG(id)(class("NSMutableArray"), sel("array")));
        MSG(void, id, id)(byName, sel("setObject:forKey:"), f, name);
        MSG(void, id)(order, sel("addObject:"), f);
      }
      if (!local && (starts(a->ifa_name, "utun") || starts(a->ifa_name, "ipsec"))) put(f, "kind", string("VPN"));
      id address = dict();
      put(address, "address", string(shown));
      put(address, "prefix", count(prefixOf(a->ifa_netmask, family)));
      MSG(void, id)(item(f, "addresses"), sel("addObject:"), address);
    }
    freeifaddrs(list);
  } else MSG(void, id)(missing, sel("addObject:"), string("its connections"));
  put(d, "interfaces", order);
  id wifi = dict();
  bool named = false;
  if (framework(SC_PATH)) {
    id (*supported)(void) = (id (*)(void))dlsym(RTLD_DEFAULT, "CNCopySupportedInterfaces");
    id (*current)(id) = (id (*)(id))dlsym(RTLD_DEFAULT, "CNCopyCurrentNetworkInfo");
    id names = supported ? supported() : 0;
    unsigned long n = names ? MSG(unsigned long)(names, sel("count")) : 0;
    for (unsigned long i = 0; i < n && current && !named; i++) {
      id info = current(MSG(id, unsigned long)(names, sel("objectAtIndex:"), i));
      if (!info) continue;
      put(wifi, "ssid", item(info, "SSID"));
      put(wifi, "bssid", item(info, "BSSID"));
      named = true;
      release(info);
    }
    if (names) release(names);
  }
  if (!named) {
    int status = MSG(int)(places(), sel("authorizationStatus"));
    put(wifi, "why", string(status == 3 || status == 4
      ? "the phone isn't on Wi-Fi, or iOS didn't say its name"
      : "iOS shows an app the Wi-Fi's name only with Location allowed for it"));
  }
  id (*current)(id) = (id (*)(id))dlsym(RTLD_DEFAULT, "WiFiDeviceClientCopyCurrentNetwork");
  id now = wifiDevice_ && current ? current(wifiDevice_) : 0;
  id here = now ? wifiNet(now, false) : 0;
  if (here) {
    if (!named) {
      put(wifi, "ssid", item(here, "ssid"));
      if (item(here, "bssid")) put(wifi, "bssid", item(here, "bssid"));
      MSG(void, id)(wifi, sel("removeObjectForKey:"), string("why"));
    }
    if (item(here, "rssi")) put(wifi, "rssi", item(here, "rssi"));
    if (item(here, "frequency")) put(wifi, "frequency", item(here, "frequency"));
  }
  if (now) release(now);
  put(d, "wifi", wifi);
  if (framework(CT_PATH) && objc_getClass("CTTelephonyNetworkInfo")) {
    id info = MSG(id)(MSG(id)((id)objc_getClass("CTTelephonyNetworkInfo"), sel("alloc")), sel("init"));
    id mobile = dict(), kinds = MSG(id)(class("NSMutableArray"), sel("array"));
    id techs = MSG(id)(info, sel("serviceCurrentRadioAccessTechnology"));
    id values = techs ? MSG(id)(techs, sel("allValues")) : 0;
    unsigned long n = values ? MSG(unsigned long)(values, sel("count")) : 0;
    for (unsigned long i = 0; i < n; i++) {
      id t = MSG(id, unsigned long)(values, sel("objectAtIndex:"), i);
      id kind = MSG(id, id, id)(t, sel("stringByReplacingOccurrencesOfString:withString:"), string("CTRadioAccessTechnology"), string(""));
      if (is(kind, "NRNSA")) kind = string("5G (NSA)");
      else if (is(kind, "NR")) kind = string("5G");
      MSG(void, id)(kinds, sel("addObject:"), kind);
    }
    put(mobile, "kinds", kinds);
    id carriers = MSG(id)(info, sel("serviceSubscriberCellularProviders"));
    id all = carriers ? MSG(id)(carriers, sel("allValues")) : 0;
    id carrier = all && MSG(unsigned long)(all, sel("count")) ? MSG(id, unsigned long)(all, sel("objectAtIndex:"), 0) : 0;
    id named2 = carrier ? MSG(id)(carrier, sel("carrierName")) : 0;
    if (named2 && !is(named2, "--")) put(mobile, "operator", named2);
    id country = carrier ? MSG(id)(carrier, sel("isoCountryCode")) : 0;
    if (country && !is(country, "--")) put(mobile, "country", country);
    put(d, "mobile", mobile);
    release(info);
  }
  if (path_) {
    id a = MSG(id)(path_, sel("mutableCopy"));
    put(a, "dns", dnsServers());
    put(d, "active", a);
    release(a);
  } else MSG(void, id)(missing, sel("addObject:"), string("the connection in use"));
  if (nearby_ && MSG(unsigned long)(nearby_, sel("count"))) put(d, "nearby", nearby_);
  else put(d, "nearbyWhy", string(!wifiDevice_ ? "the phone's Wi-Fi didn't answer PocketGod (is Wi-Fi on?)"
                                  : scanning_ ? "the phone's look around didn't finish in time: ask again" : "none heard"));
  put(d, "missing", missing);
  answerOnce(&netAsk_, d);
}

/* The Bluetooth Low Energy devices around the phone (CBCentralManager), heard for a few seconds; iOS asks the user the
   first time (NSBluetoothAlwaysUsageDescription), and the scan starts once Bluetooth says it is on. */
static id ble_, bleAsk_, bleSeen_;
static double bleFor_;
static bool bleScanning_;
static void bleRefused(const char *why) {
  notLater("bleLate");
  notLater("bleDone");
  refuseOnce(&bleAsk_, why);
}
static void bleState(id self, SEL cmd, id central) {
  (void)self, (void)cmd;
  if (!bleAsk_ || bleScanning_) return;
  long state = MSG(long)(central, sel("state"));
  if (state == 5 /* poweredOn */) {
    MSG(void, id, id)(central, sel("scanForPeripheralsWithServices:options:"), (id)0, (id)0);
    bleScanning_ = true;
    later("bleDone", bleFor_);
  } else if (state == 3) bleRefused("Bluetooth is off for PocketGod: let it in the phone's Settings, under PocketGod.");
  else if (state == 4) bleRefused("Bluetooth is turned off on the phone: turn it on in Control Center or Settings.");
  else if (state == 2) bleRefused("This phone has no Bluetooth Low Energy PocketGod can use.");
}
static void bleFound(id self, SEL cmd, id central, id peripheral, id adv, id rssi) {
  (void)self, (void)cmd, (void)central;
  if (!bleSeen_ || !peripheral) return;
  int r = rssi ? MSG(int)(rssi, sel("intValue")) : 127;
  if (r == 127) return;
  id key = MSG(id)(MSG(id)(peripheral, sel("identifier")), sel("UUIDString"));
  if (!key) return;
  id e = dict();
  put(e, "id", key);
  id name = MSG(id)(peripheral, sel("name"));
  if (!name) name = item(adv, "kCBAdvDataLocalName");
  put(e, "name", name ? name : string(""));
  put(e, "rssi", count(r));
  put(e, "tx", item(adv, "kCBAdvDataTxPowerLevel"));
  id connectable = item(adv, "kCBAdvDataIsConnectable");
  if (connectable) put(e, "connectable", yes(MSG(bool)(connectable, sel("boolValue"))));
  id uuids = item(adv, "kCBAdvDataServiceUUIDs"), services = MSG(id)(class("NSMutableArray"), sel("array"));
  unsigned long n = uuids ? MSG(unsigned long)(uuids, sel("count")) : 0;
  for (unsigned long i = 0; i < n && i < 12; i++) {
    id u = MSG(id, unsigned long)(uuids, sel("objectAtIndex:"), i);
    id t = u ? MSG(id)(u, sel("UUIDString")) : 0;
    if (t) MSG(void, id)(services, sel("addObject:"), t);
  }
  put(e, "services", services);
  put(e, "maker", hexOf(item(adv, "kCBAdvDataManufacturerData"), true, 48));
  MSG(void, id, id)(bleSeen_, sel("setObject:forKey:"), e, key);
}
static void bleDone(id self, SEL cmd) {
  (void)self, (void)cmd;
  notLater("bleLate");
  if (ble_ && bleScanning_) MSG(void)(ble_, sel("stopScan"));
  bleScanning_ = false;
  if (!bleAsk_) return;
  id d = dict();
  put(d, "ok", yes(true));
  put(d, "devices", bleSeen_ ? MSG(id)(bleSeen_, sel("allValues")) : MSG(id)(class("NSArray"), sel("array")));
  answerOnce(&bleAsk_, d);
}
static void bleLate(id self, SEL cmd) {
  if (bleScanning_) return bleDone(self, cmd);
  bleRefused("Bluetooth didn't come on for PocketGod in time (was the phone's question answered?).");
}
static void bluetooth(id ident, id ask) {
  if (bleAsk_) return refuse(ident, "The phone is already looking for Bluetooth devices: ask again in a moment.");
  if (!framework(BT_PATH) || !objc_getClass("CBCentralManager")) return refuse(ident, "This phone has no Bluetooth PocketGod can use.");
  conform(MSG(Class)(delegate_, sel("class")), "CBCentralManagerDelegate");
  long seconds = numberAt(ask, "seconds", 8);
  bleFor_ = seconds < 1 ? 1 : seconds > 30 ? 30 : seconds;
  waiting(&bleAsk_, ident);
  if (bleSeen_) release(bleSeen_);
  bleSeen_ = retain(dict());
  bleScanning_ = false;
  if (!ble_) ble_ = MSG(id, id, id)(MSG(id)((id)objc_getClass("CBCentralManager"), sel("alloc")), sel("initWithDelegate:queue:"), delegate_, (id)0);
  else bleState(delegate_, 0, ble_);
  later("bleLate", bleFor_ + 20);
}

/* One NFC tag's records (NFCNDEFReaderSession: iOS's own sheet; its NFC entitlement, which TrollStore keeps). */
static id nfcAsk_, nfcSession_;
#define NFC_NONE "This iPhone can't read NFC tags for PocketGod (was it installed with TrollStore, which keeps its NFC entitlement?)."
static const char *URI_START[] = {"", "http://www.", "https://www.", "http://", "https://", "tel:", "mailto:", "ftp://anonymous:anonymous@",
  "ftp://ftp.", "ftps://", "sftp://", "smb://", "nfs://", "ftp://", "dav://", "news:", "telnet://", "imap:", "rtsp://", "urn:",
  "pop:", "sip:", "sips:", "tftp:", "btspp://", "btl2cap://", "btgoep://", "tcpobex://", "irdaobex://", "file://", "urn:epc:id:",
  "urn:epc:tag:", "urn:epc:pat:", "urn:epc:raw:", "urn:epc:", "urn:nfc:"};
static void nfcRead(id self, SEL cmd, id session, id messages) {
  (void)self, (void)cmd, (void)session;
  id d = dict(), records = MSG(id)(class("NSMutableArray"), sel("array"));
  put(d, "ok", yes(true));
  put(d, "kind", string("NDEF"));
  unsigned long n = messages ? MSG(unsigned long)(messages, sel("count")) : 0;
  for (unsigned long i = 0; i < n; i++) {
    id recs = MSG(id)(MSG(id, unsigned long)(messages, sel("objectAtIndex:"), i), sel("records"));
    unsigned long m = recs ? MSG(unsigned long)(recs, sel("count")) : 0;
    for (unsigned long j = 0; j < m && j < 32; j++) {
      id rec = MSG(id, unsigned long)(recs, sel("objectAtIndex:"), j);
      uint8_t tnf = MSG(uint8_t)(rec, sel("typeNameFormat"));
      id type = MSG(id)(rec, sel("type")), payload = MSG(id)(rec, sel("payload"));
      const uint8_t *t = type ? MSG(const void *)(type, sel("bytes")) : 0;
      unsigned long tn = type ? MSG(unsigned long)(type, sel("length")) : 0;
      const uint8_t *p = payload ? MSG(const void *)(payload, sel("bytes")) : 0;
      unsigned long pn = payload ? MSG(unsigned long)(payload, sel("length")) : 0;
      id r = dict();
      if (tnf == 1 && tn == 1 && t[0] == 'U' && pn >= 1) {
        put(r, "type", string("link"));
        id rest = text(p + 1, pn - 1);
        put(r, "uri", join(string(p[0] < sizeof URI_START / sizeof URI_START[0] ? URI_START[p[0]] : ""), rest));
      } else if (tnf == 1 && tn == 1 && t[0] == 'T' && pn >= 1 && (unsigned long)(1 + (p[0] & 0x3f)) <= pn) {
        put(r, "type", string("text"));
        unsigned long skip = 1 + (p[0] & 0x3f);
        put(r, "text", textIn(p + skip, pn - skip, (p[0] & 0x80) ? 10 /* UTF-16 */ : 4 /* UTF-8 */));
      } else {
        put(r, "type", tn ? text(t, tn) : string(tnf == 3 ? "uri" : "data"));
        put(r, "data", hexOf(payload, false, 240));
      }
      MSG(void, id)(records, sel("addObject:"), r);
    }
  }
  put(d, "records", records);
  answerOnce(&nfcAsk_, d);
}
static void nfcGone(id self, SEL cmd, id session, id error) {
  (void)self, (void)cmd, (void)session;
  if (nfcSession_) { release(nfcSession_); nfcSession_ = 0; }
  if (!nfcAsk_) return;
  long code = error ? MSG(long)(error, sel("code")) : 0;
  if (code == 200) return refuseOnce(&nfcAsk_, "Put away on the phone: no tag was read.");
  if (code == 201) return refuseOnce(&nfcAsk_, "No tag came within a minute: nothing was read.");
  if (code == 1 || code == 2) return refuseOnce(&nfcAsk_, NFC_NONE);
  id why = said_(error);
  refuseOnce(&nfcAsk_, why ? MSG(const char *)(why, sel("UTF8String")) : "The tag couldn't be read.");
}
static void nfcActive(id self, SEL cmd, id session) { (void)self, (void)cmd, (void)session; }
static void nfc(id ident, id ask) {
  if (nfcAsk_) return refuse(ident, "The phone is already waiting for a tag: hold one to it, or put its sheet away.");
  id reader = framework(NFC_PATH) ? (id)objc_getClass("NFCNDEFReaderSession") : 0;
  if (!reader || !MSG(bool)(reader, sel("readingAvailable"))) return refuse(ident, NFC_NONE);
  conform(MSG(Class)(delegate_, sel("class")), "NFCNDEFReaderSessionDelegate");
  waiting(&nfcAsk_, ident);
  nfcSession_ = MSG(id, id, id, bool)(MSG(id)(reader, sel("alloc")), sel("initWithDelegate:queue:invalidateAfterFirstRead:"), delegate_, (id)0, true);
  id why = said(ask, "why");
  if (why) MSG(void, id)(nfcSession_, sel("setAlertMessage:"), why);
  MSG(void)(nfcSession_, sel("beginSession"));
}

/* -- a web request, made by the phone */

static id session_, fetches_;    /* (NSURLSession, its delegate the scene's; each task's {ident, data, max, save, size}) */
#define FETCH_MOST (100.0 * 1024 * 1024)
static void fetch(id ident, id ask) {
  id given = said(ask, "url");
  id url = given ? MSG(id, id)(class("NSURL"), sel("URLWithString:"), given) : 0;
  id scheme = url ? MSG(id)(MSG(id)(url, sel("scheme")), sel("lowercaseString")) : 0;
  if (!url || !(is(scheme, "http") || is(scheme, "https")) || !MSG(id)(url, sel("host"))) return refuse(ident, "Only http and https addresses.");
  id save = said(ask, "save"), saveUrl = 0;
  if (save && MSG(unsigned long)(save, sel("length"))) {
    const char *why = 0;
    id parts = 0;
    saveUrl = where(save, true, &parts, 0, &why);
    if (!saveUrl) return refuse(ident, why);
    if (MSG(unsigned long)(parts, sel("count")) < 2) return refuse(ident, "Name a file in Downloads.");
    if (isFolder(saveUrl)) return refuse(ident, "A folder has that name there: it was left as it is.");
    save = MSG(id, id)(parts, sel("componentsJoinedByString:"), string("/"));
  } else save = 0;
  if (!session_) {
    id config = MSG(id)(class("NSURLSessionConfiguration"), sel("ephemeralSessionConfiguration"));
    session_ = retain(MSG(id, id, id, id)(class("NSURLSession"), sel("sessionWithConfiguration:delegate:delegateQueue:"), config, delegate_,
                                          MSG(id)(class("NSOperationQueue"), sel("mainQueue"))));
    fetches_ = MSG(id)(MSG(id)(class("NSMutableDictionary"), sel("alloc")), sel("init"));
  }
  id request = MSG(id, id)(class("NSMutableURLRequest"), sel("requestWithURL:"), url);
  id method = said(ask, "method");
  method = method && MSG(unsigned long)(method, sel("length")) ? MSG(id)(method, sel("uppercaseString")) : string("GET");
  MSG(void, id)(request, sel("setHTTPMethod:"), method);
  MSG(void, double)(request, sel("setTimeoutInterval:"), 60.0);
  id headers = MSG(id, id)(ask, sel("objectForKey:"), string("headers"));
  if (headers && MSG(bool, id)(headers, sel("isKindOfClass:"), class("NSDictionary"))) {
    id keys = MSG(id)(headers, sel("allKeys"));
    unsigned long n = MSG(unsigned long)(keys, sel("count"));
    for (unsigned long i = 0; i < n; i++) {
      id k = MSG(id, unsigned long)(keys, sel("objectAtIndex:"), i);
      id v = MSG(id, id)(headers, sel("objectForKey:"), k);
      if (MSG(bool, id)(k, sel("isKindOfClass:"), class("NSString")) && MSG(bool, id)(v, sel("isKindOfClass:"), class("NSString")))
        MSG(void, id, id)(request, sel("setValue:forHTTPHeaderField:"), v, k);
    }
  }
  id body = said(ask, "body");
  if (body && MSG(unsigned long)(body, sel("length")) && !is(method, "GET") && !is(method, "HEAD"))
    MSG(void, id)(request, sel("setHTTPBody:"), MSG(id, unsigned long)(body, sel("dataUsingEncoding:"), 4));
  id task = MSG(id, id)(session_, sel("dataTaskWithRequest:"), request);
  id entry = dict();
  put(entry, "ident", ident);
  put(entry, "data", MSG(id)(class("NSMutableData"), sel("data")));
  put(entry, "max", count(numberAt(ask, "max", 100001)));
  put(entry, "size", count(0));
  if (saveUrl) put(entry, "saveUrl", saveUrl), put(entry, "save", save);
  MSG(void, id, id)(fetches_, sel("setObject:forKey:"), entry, count((long long)MSG(unsigned long)(task, sel("taskIdentifier"))));
  say(join(string("a web request for one of the agents: "), MSG(id)(url, sel("host"))));
  MSG(void)(task, sel("resume"));
}
static id entryOf(id task) {
  return fetches_ && task ? MSG(id, id)(fetches_, sel("objectForKey:"), count((long long)MSG(unsigned long)(task, sel("taskIdentifier")))) : 0;
}
/* NSURLSessionDataDelegate URLSession:dataTask:didReceiveData: — what came, kept (all of it to save; else the first
   max bytes, the rest counted). */
static void fetchGot(id self, SEL cmd, id session, id task, id data) {
  (void)self, (void)cmd, (void)session;
  id entry = entryOf(task);
  if (!entry) return;
  long long size = numberAt(entry, "size", 0) + (long long)MSG(unsigned long)(data, sel("length"));
  put(entry, "size", count(size));
  id kept = MSG(id, id)(entry, sel("objectForKey:"), string("data"));
  if (MSG(id, id)(entry, sel("objectForKey:"), string("saveUrl"))) {
    if ((double)size > FETCH_MOST) { put(entry, "tooBig", yes(true)); MSG(void)(task, sel("cancel")); return; }
    MSG(void, id)(kept, sel("appendData:"), data);
    return;
  }
  long long max = numberAt(entry, "max", 100001), have = (long long)MSG(unsigned long)(kept, sel("length"));
  if (have < max) {
    unsigned long n = MSG(unsigned long)(data, sel("length"));
    unsigned long take = (long long)n < max - have ? n : (unsigned long)(max - have);
    MSG(void, id)(kept, sel("appendData:"), take == n ? data : MSG(id, Range)(data, sel("subdataWithRange:"), (Range){0, take}));
  }
}
/* NSURLSessionTaskDelegate URLSession:task:didCompleteWithError: — the answer, or why there is none. */
static void fetchDone(id self, SEL cmd, id session, id task, id error) {
  (void)self, (void)cmd, (void)session;
  id entry = entryOf(task);
  if (!entry) return;
  MSG(id)(entry, sel("retain"));
  MSG(void, id)(fetches_, sel("removeObjectForKey:"), count((long long)MSG(unsigned long)(task, sel("taskIdentifier"))));
  id ident = MSG(id, id)(entry, sel("objectForKey:"), string("ident"));
  bool tooBig = false;
  yesFor(entry, "tooBig", &tooBig);
  if (tooBig) { refuse(ident, "Too big to keep on the phone (100 MB at most)."); release(entry); return; }
  if (error) {
    id d = dict();
    put(d, "ok", yes(false));
    put(d, "text", join(string("It couldn't be reached from the phone: "), said_(error)));
    answer(ident, d);
    release(entry);
    return;
  }
  id response = MSG(id)(task, sel("response"));
  id d = dict();
  long status = 0;
  if (response && MSG(bool, id)(response, sel("isKindOfClass:"), class("NSHTTPURLResponse"))) {
    status = MSG(long)(response, sel("statusCode"));
    put(d, "headers", MSG(id)(response, sel("allHeaderFields")));
    put(d, "statusText", MSG(id, long)(class("NSHTTPURLResponse"), sel("localizedStringForStatusCode:"), status));
  }
  put(d, "ok", yes(true));
  put(d, "status", count(status));
  if (response) put(d, "url", MSG(id)(MSG(id)(response, sel("URL")), sel("absoluteString")));
  long long size = numberAt(entry, "size", 0);
  put(d, "size", count(size));
  id kept = MSG(id, id)(entry, sel("objectForKey:"), string("data"));
  id saveUrl = MSG(id, id)(entry, sel("objectForKey:"), string("saveUrl"));
  if (saveUrl) {
    id e = 0;
    MSG(bool, id, bool, id, id *)(fileManager(), sel("createDirectoryAtURL:withIntermediateDirectories:attributes:error:"), MSG(id)(saveUrl, sel("URLByDeletingLastPathComponent")), true, (id)0, (id *)0);
    if (!MSG(bool, id, unsigned long, id *)(kept, sel("writeToURL:options:error:"), saveUrl, 1 /* atomically */, &e)) {
      refuse(ident, "It came, but couldn't be kept on the phone.");
      release(entry);
      return;
    }
    put(d, "saved", MSG(id, id)(entry, sel("objectForKey:"), string("save")));
  } else {
    put(d, "data", MSG(id, unsigned long)(kept, sel("base64EncodedStringWithOptions:"), 0));
    put(d, "cut", yes(size > (long long)MSG(unsigned long)(kept, sel("length"))));
  }
  answer(ident, d);
  release(entry);
}

/* -- a notification */

static id noteAsk_, note_;            /* the page's request waiting for iOS's answer, and what it asked for */
/* requestAuthorizationWithOptions:completionHandler:'s block (on another thread): its answer, to the main one. */
static void noteLet(struct global *b, bool granted, id error) {
  (void)b, (void)error;
  MSG(void, SEL, id, bool)(app_, sel("performSelectorOnMainThread:withObject:waitUntilDone:"), sel("noteGo:"), yes(granted), false);
}
static struct global noteLetBlock_ = GLOBAL_BLOCK(noteLet);
static void notify(id ident, id ask) {
  if (noteAsk_) return refuse(ident, "The phone is already showing one: ask again in a moment.");
  waiting(&noteAsk_, ident);
  if (note_) release(note_);
  note_ = retain(ask);
  id center = MSG(id)((id)&OBJC_CLASS_$_UNUserNotificationCenter, sel("currentNotificationCenter"));
  MSG(void, unsigned long, void *)(center, sel("requestAuthorizationWithOptions:completionHandler:"), (1 << 2) | (1 << 1) /* alert, sound */, &noteLetBlock_);
}
static void noteGo(id self, SEL cmd, id granted) {
  (void)self, (void)cmd;
  if (!noteAsk_) return;
  if (!MSG(bool)(granted, sel("boolValue"))) return refuseOnce(&noteAsk_, "Notifications are off for PocketGod: let them in the phone's Settings, under PocketGod, Notifications.");
  id content = make("UNMutableNotificationContent");
  id title = said(note_, "title"), text = said(note_, "text");
  MSG(void, id)(content, sel("setTitle:"), title ? title : string("PocketGod"));
  if (text) MSG(void, id)(content, sel("setBody:"), text);
  MSG(void, id)(content, sel("setSound:"), MSG(id)(class("UNNotificationSound"), sel("defaultSound")));
  long long after = numberAt(note_, "after", 0);
  id trigger = after > 0 ? MSG(id, double, bool)(class("UNTimeIntervalNotificationTrigger"), sel("triggerWithTimeInterval:repeats:"), (double)after, false) : 0;
  id name = MSG(id)(MSG(id)(class("NSUUID"), sel("UUID")), sel("UUIDString"));
  id request = MSG(id, id, id, id)(class("UNNotificationRequest"), sel("requestWithIdentifier:content:trigger:"), name, content, trigger);
  release(content);
  MSG(void, id, id)(MSG(id)((id)&OBJC_CLASS_$_UNUserNotificationCenter, sel("currentNotificationCenter")), sel("addNotificationRequest:withCompletionHandler:"), request, (id)0);
  id d = dict();
  put(d, "ok", yes(true));
  answerOnce(&noteAsk_, d);
}
/* UNUserNotificationCenterDelegate: one shown while PocketGod is open shows as a banner too; a tap on one is taken. */
static void noteShow(id self, SEL cmd, id center, id note, struct block *done) {
  (void)self, (void)cmd, (void)center, (void)note;
  ((void (*)(struct block *, unsigned long))done->invoke)(done, (1 << 4) | (1 << 3) | (1 << 1) /* banner, list, sound */);
}
static void noteTapped(id self, SEL cmd, id center, id response, struct block *done) {
  (void)self, (void)cmd, (void)center, (void)response;
  ((void (*)(struct block *))done->invoke)(done);
}

/* -- something opened */

static id openAsk_;
/* openURL:options:completionHandler:'s block (on the main thread): whether an app took it. */
static void opened(struct global *b, bool ok) {
  (void)b;
  if (!openAsk_) return;
  if (!ok) return refuseOnce(&openAsk_, "The phone has nothing that opens it.");
  id d = dict();
  put(d, "ok", yes(true));
  answerOnce(&openAsk_, d);
}
static struct global openedBlock_ = GLOBAL_BLOCK(opened);
static void openIt(id ident, id ask) {
  id link = said(ask, "url");
  if (link && MSG(unsigned long)(link, sel("length"))) {
    id url = MSG(id, id)(class("NSURL"), sel("URLWithString:"), link);
    if (!url || !MSG(id)(url, sel("scheme"))) return refuse(ident, "That isn't a link the phone can open.");
    if (openAsk_) return refuse(ident, "The phone is already opening one: ask again in a moment.");
    waiting(&openAsk_, ident);
    say(join(string("a link one of the agents opened: "), MSG(id)(url, sel("scheme"))));
    MSG(void, id, id, void *)(MSG(id)(class("UIApplication"), sel("sharedApplication")), sel("openURL:options:completionHandler:"), url,
                              MSG(id)(class("NSDictionary"), sel("dictionary")), &openedBlock_);
    return;
  }
  const char *why = 0;
  id parts = 0;
  id url = where(said(ask, "path"), false, &parts, 0, &why);
  if (!url) return refuse(ident, why);
  if (!there(url) || isFolder(url)) return refuse(ident, "No such file.");
  id top = window_ ? MSG(id)(window_, sel("rootViewController")) : 0;
  while (top && MSG(id)(top, sel("presentedViewController"))) top = MSG(id)(top, sel("presentedViewController"));
  if (!top) return refuse(ident, "PocketGod isn't showing: it opens the share list once it is.");
  id items = MSG(id, id)(class("NSArray"), sel("arrayWithObject:"), url);
  id sheet = MSG(id, id, id)(MSG(id)(class("UIActivityViewController"), sel("alloc")), sel("initWithActivityItems:applicationActivities:"), items, (id)0);
  id pop = MSG(id)(sheet, sel("popoverPresentationController"));
  if (pop) MSG(void, id)(pop, sel("setSourceView:"), MSG(id)(top, sel("view")));
  MSG(void, id, bool, id)(top, sel("presentViewController:animated:completion:"), sheet, true, (id)0);
  release(sheet);
  sayC("the share list, for a file one of the agents opened");
  id d = dict();
  put(d, "ok", yes(true));
  put(d, "text", string("The share list is open on the phone."));
  answer(ident, d);
}

/*
 * WKUIDelegate webView:requestMediaCapturePermissionForOrigin:initiatedByFrame:type:decisionHandler: (iOS 15) — the
 * camera and the microphone, for the page's own sheets (a photo or a recording for one of the agents, once the user opens them):
 * granted to the page's own address, to no other, without WebKit asking again (iOS asks once, for the app).
 */
static void capture(id self, SEL cmd, id webView, id origin, id frame, long type, struct block *decided) {
  (void)self, (void)cmd, (void)webView, (void)frame, (void)type;
  id host = MSG(id)(origin, sel("host"));
  bool ours = host && host_ && MSG(bool, id)(host, sel("isEqualToString:"), host_);
  DECIDE(decided, ours ? 1 /* WKPermissionDecisionGrant */ : 2 /* WKPermissionDecisionDeny */);
}

/* -- Which app talks to which server (0.0.36) ---------------------------------------------------------------------- */

/*
 * iOS's own list of every connection on the phone: NetworkStatistics, a private framework in iOS's shared cache. Its
 * manager hands each TCP and UDP socket over as a source, with a description (the process, and its effective one for
 * a socket made on another's behalf; the two addresses and ports; the state) and counts (bytes in and out). TrollStore's
 * entitlement com.apple.private.network.statistics opens it (ios/trollstore-build.entitlements). Watched from the page's
 * first traffic ask until 10 minutes after its last; a connection gone is kept 5 minutes. Before the framework, the
 * kernel's own door to it (the control com.apple.network.statistics) is tried, so a refusal is said with its error.
 * Each source's blocks are laid out here, one set to a slot, global (never copied): the slot is in them.
 */
#define NSTAT_PATH "/System/Library/PrivateFrameworks/NetworkStatistics.framework/NetworkStatistics"
#define FLOWS 400
struct slotBlock {
  void *isa;
  int32_t flags, reserved;
  void *invoke;
  struct descriptor *descriptor;
  int slot;
};
static struct descriptor slotSize_ = {0, sizeof(struct slotBlock)};
struct flow {
  void *source;
  bool used, gone, seenRemote;
  char process[64];
  int pid, epid;
  char proto[4];
  char remote[64], local[64];
  int rport, lport;
  char state[24];
  long long rx, tx;
  double first, last, goneAt;
  struct slotBlock described, counted, removed;
};
static struct flow flows_[FLOWS];
static void *nstat_;
static double trafficSince_, trafficAsked_;
static id trafficAsk_, trafficApps_;
static char trafficWhy_[240];
static id nstatKey(const char *name) {
  id *k = (id *)dlsym(RTLD_DEFAULT, name);
  return k ? *k : 0;
}
static id inDict(id d, id key) { return d && key ? MSG(id, id)(d, sel("objectForKey:"), key) : 0; }
static bool isA(id v, const char *cls) { return v && MSG(bool, id)(v, sel("isKindOfClass:"), class(cls)); }
static void copyText(char *to, unsigned long size, id s) {
  const char *t = isA(s, "NSString") ? MSG(const char *)(s, sel("UTF8String")) : 0;
  unsigned long i = 0;
  for (; t && t[i] && i + 1 < size; i++) to[i] = t[i];
  to[i] = 0;
}
/* A socket address (struct sockaddr, as NSData) as text and its port; false for none (unspecified, or no family). */
static bool addressOf(id data, char *out, uint32_t size, int *port) {
  if (!isA(data, "NSData")) return false;
  unsigned long n = MSG(unsigned long)(data, sel("length"));
  const uint8_t *b = MSG(const void *)(data, sel("bytes"));
  if (!b || n < 8) return false;
  int family = b[1];
  if (!((family == 2 && n >= 8) || (family == 30 && n >= 24))) return false;
  *port = (b[2] << 8) | b[3];
  bool local;
  return shownAddress(family, b + (family == 2 ? 4 : 8), out, size, &local);
}
static const char *TCP_STATES[] = {"Closed", "Listen", "SynSent", "SynReceived", "Established", "CloseWait", "FinWait1",
                                   "Closing", "LastAck", "FinWait2", "TimeWait"};
static void flowDescribed(struct slotBlock *b, id d) {
  struct flow *f = &flows_[b->slot];
  if (!f->used || !d) return;
  id v = inDict(d, nstatKey("kNStatSrcKeyProcessName"));
  if (isA(v, "NSString")) copyText(f->process, sizeof f->process, v);
  v = inDict(d, nstatKey("kNStatSrcKeyPID"));
  if (isA(v, "NSNumber")) f->pid = MSG(int)(v, sel("intValue"));
  v = inDict(d, nstatKey("kNStatSrcKeyEPID"));
  if (isA(v, "NSNumber")) f->epid = MSG(int)(v, sel("intValue"));
  v = inDict(d, nstatKey("kNStatSrcKeyProvider"));
  if (isA(v, "NSString")) {
    const char *p = MSG(const char *)(v, sel("UTF8String"));
    if (p && (p[0] == 'T' || p[0] == 't')) { f->proto[0] = 't'; f->proto[1] = 'c'; f->proto[2] = 'p'; f->proto[3] = 0; }
    else if (p && (p[0] == 'U' || p[0] == 'u')) { f->proto[0] = 'u'; f->proto[1] = 'd'; f->proto[2] = 'p'; f->proto[3] = 0; }
  }
  v = inDict(d, nstatKey("kNStatSrcKeyTCPState"));
  if (isA(v, "NSString")) copyText(f->state, sizeof f->state, v);
  else if (isA(v, "NSNumber")) {
    int s = MSG(int)(v, sel("intValue"));
    const char *w = s >= 0 && s <= 10 ? TCP_STATES[s] : "";
    unsigned long i = 0;
    for (; w[i] && i + 1 < sizeof f->state; i++) f->state[i] = w[i];
    f->state[i] = 0;
  }
  if (v && !f->proto[0]) { f->proto[0] = 't'; f->proto[1] = 'c'; f->proto[2] = 'p'; f->proto[3] = 0; }
  int port = 0;
  if (addressOf(inDict(d, nstatKey("kNStatSrcKeyRemote")), f->remote, sizeof f->remote, &port)) { f->rport = port; f->seenRemote = true; }
  if (addressOf(inDict(d, nstatKey("kNStatSrcKeyLocal")), f->local, sizeof f->local, &port)) f->lport = port;
  v = inDict(d, nstatKey("kNStatSrcKeyRxBytes"));
  if (isA(v, "NSNumber")) { long long x = MSG(long long)(v, sel("longLongValue")); if (x != f->rx) { f->rx = x; f->last = now(); } }
  v = inDict(d, nstatKey("kNStatSrcKeyTxBytes"));
  if (isA(v, "NSNumber")) { long long x = MSG(long long)(v, sel("longLongValue")); if (x != f->tx) { f->tx = x; f->last = now(); } }
}
static void flowCounted(struct slotBlock *b, id d) { flowDescribed(b, d); }
static void flowRemoved(struct slotBlock *b) {
  struct flow *f = &flows_[b->slot];
  if (!f->used) return;
  f->gone = true;
  f->goneAt = now();
  f->source = 0;
  if (f->state[0] && f->proto[0] == 't') { f->state[0] = 'C'; f->state[1] = 'l'; f->state[2] = 'o'; f->state[3] = 's'; f->state[4] = 'e'; f->state[5] = 'd'; f->state[6] = 0; }
}
static void flowAdded(struct global *b, void *source, void *unused) {
  (void)b, (void)unused;
  void (*setDesc)(void *, void *) = (void (*)(void *, void *))dlsym(RTLD_DEFAULT, "NStatSourceSetDescriptionBlock");
  void (*setCounts)(void *, void *) = (void (*)(void *, void *))dlsym(RTLD_DEFAULT, "NStatSourceSetCountsBlock");
  void (*setRemoved)(void *, void *) = (void (*)(void *, void *))dlsym(RTLD_DEFAULT, "NStatSourceSetRemovedBlock");
  void (*query)(void *) = (void (*)(void *))dlsym(RTLD_DEFAULT, "NStatSourceQueryDescription");
  if (!source || !setDesc || !setRemoved) return;
  int slot = -1;
  double t = now();
  for (int i = 0; i < FLOWS && slot < 0; i++) if (!flows_[i].used) slot = i;
  for (int i = 0; i < FLOWS && slot < 0; i++) if (flows_[i].gone && t - flows_[i].goneAt > 300) slot = i;   /* (gone 5 minutes) */
  if (slot < 0) return;                                                              /* (400 at once: the rest unseen) */
  struct flow *f = &flows_[slot];
  for (unsigned long i = 0; i < sizeof *f; i++) ((uint8_t *)f)[i] = 0;
  f->used = true;
  f->source = source;
  f->first = f->last = t;
  struct slotBlock d = {(void *)_NSConcreteGlobalBlock, 1 << 28, 0, (void *)flowDescribed, &slotSize_, slot};
  struct slotBlock c = {(void *)_NSConcreteGlobalBlock, 1 << 28, 0, (void *)flowCounted, &slotSize_, slot};
  struct slotBlock r = {(void *)_NSConcreteGlobalBlock, 1 << 28, 0, (void *)flowRemoved, &slotSize_, slot};
  f->described = d;
  f->counted = c;
  f->removed = r;
  setDesc(source, &f->described);
  if (setCounts) setCounts(source, &f->counted);
  setRemoved(source, &f->removed);
  if (query) query(source);
}
static struct global flowAddedBlock_ = GLOBAL_BLOCK(flowAdded);
static void queried(struct global *b) { (void)b; }
static struct global queriedBlock_ = GLOBAL_BLOCK(queried);
/* The kernel's door to the list, tried first: 0 when it opens, else the error (errno) it refused with. */
static int nstatDoor(void) {
  int (*sock)(int, int, int) = (int (*)(int, int, int))dlsym(RTLD_DEFAULT, "socket");
  int (*ctl)(int, unsigned long, void *) = (int (*)(int, unsigned long, void *))dlsym(RTLD_DEFAULT, "ioctl");
  int (*join)(int, const void *, uint32_t) = (int (*)(int, const void *, uint32_t))dlsym(RTLD_DEFAULT, "connect");
  int (*shut)(int) = (int (*)(int))dlsym(RTLD_DEFAULT, "close");
  int *(*err)(void) = (int *(*)(void))dlsym(RTLD_DEFAULT, "__error");
  if (!sock || !ctl || !join || !shut || !err) return -1;
  int fd = sock(32 /* PF_SYSTEM */, 2 /* SOCK_DGRAM */, 2 /* SYSPROTO_CONTROL */);
  if (fd < 0) return *err();
  struct { uint32_t id; char name[96]; } info;
  for (unsigned long i = 0; i < sizeof info; i++) ((uint8_t *)&info)[i] = 0;
  const char *name = "com.apple.network.statistics";
  for (int i = 0; name[i]; i++) info.name[i] = name[i];
  if (ctl(fd, 0xc0644e03UL /* CTLIOCGINFO */, &info) != 0) { int e = *err(); shut(fd); return e; }
  struct { uint8_t len, family; uint16_t sysaddr; uint32_t id, unit, reserved[5]; } at;
  for (unsigned long i = 0; i < sizeof at; i++) ((uint8_t *)&at)[i] = 0;
  at.len = sizeof at;
  at.family = 32;                     /* AF_SYSTEM */
  at.sysaddr = 2;                     /* AF_SYS_CONTROL */
  at.id = info.id;
  int e = join(fd, &at, sizeof at) == 0 ? 0 : *err();
  shut(fd);
  return e;
}
static void sayWhy(const char *a, int n, const char *b) {
  char num[16];
  int k = 0, m = n < 0 ? -n : n;
  char rev[16];
  int r = 0;
  do { rev[r++] = (char)('0' + m % 10); m /= 10; } while (m && r < 15);
  if (n < 0) num[k++] = '-';
  while (r) num[k++] = rev[--r];
  num[k] = 0;
  unsigned long i = 0;
  for (const char *p = a; *p && i + 1 < sizeof trafficWhy_; p++) trafficWhy_[i++] = *p;
  for (const char *p = num; *p && i + 1 < sizeof trafficWhy_; p++) trafficWhy_[i++] = *p;
  for (const char *p = b; *p && i + 1 < sizeof trafficWhy_; p++) trafficWhy_[i++] = *p;
  trafficWhy_[i] = 0;
}
static void setWhy(const char *w) {
  unsigned long i = 0;
  for (; w[i] && i + 1 < sizeof trafficWhy_; i++) trafficWhy_[i] = w[i];
  trafficWhy_[i] = 0;
}
static bool trafficStart(void) {
  if (nstat_) return true;
  trafficWhy_[0] = 0;
  int door = nstatDoor();
  if (door > 0) {
    sayWhy("iOS refused PocketGod its list of connections (error ", door, door == 1 ? ": not permitted). Its TrollStore entitlement, com.apple.private.network.statistics, opens it." : ").");
    return false;
  }
  if (!dlopen(NSTAT_PATH, RTLD_LAZY)) { setWhy("This iPhone has no NetworkStatistics, iOS's own list of connections."); return false; }
  void *(*create)(void *, void *, void *) = (void *(*)(void *, void *, void *))dlsym(RTLD_DEFAULT, "NStatManagerCreate");
  void (*tcp)(void *) = (void (*)(void *))dlsym(RTLD_DEFAULT, "NStatManagerAddAllTCP");
  void (*udp)(void *) = (void (*)(void *))dlsym(RTLD_DEFAULT, "NStatManagerAddAllUDP");
  void *mainQueue = dlsym(RTLD_DEFAULT, "_dispatch_main_q");
  if (!create || !tcp || !mainQueue) { setWhy("This iPhone's NetworkStatistics has none of what PocketGod reads it with."); return false; }
  for (int i = 0; i < FLOWS; i++) flows_[i].used = false;
  nstat_ = create(0, mainQueue, &flowAddedBlock_);
  if (!nstat_) { setWhy("iOS's list of connections didn't open: its manager wasn't made."); return false; }
  tcp(nstat_);
  if (udp) udp(nstat_);
  trafficSince_ = now();
  return true;
}
static void trafficStop(void) {
  void (*destroy)(void *) = (void (*)(void *))dlsym(RTLD_DEFAULT, "NStatManagerDestroy");
  if (nstat_ && destroy) destroy(nstat_);
  nstat_ = 0;
  for (int i = 0; i < FLOWS; i++) { flows_[i].used = false; flows_[i].source = 0; }
}
/* Ten minutes after the last ask: the list let go. */
static void trafficIdle(id self, SEL cmd) {
  (void)self, (void)cmd;
  if (nstat_ && now() - trafficAsked_ >= 590) trafficStop();
}
/* The apps on the phone by their executables (LSApplicationWorkspace, iOS's own: their names and identifiers), once. */
static id appsByExecutable(void) {
  if (trafficApps_) return trafficApps_;
  trafficApps_ = retain(dict());
  dlopen("/System/Library/Frameworks/CoreServices.framework/CoreServices", RTLD_LAZY);
  dlopen("/System/Library/Frameworks/MobileCoreServices.framework/MobileCoreServices", RTLD_LAZY);
  id ws = class("LSApplicationWorkspace") ? MSG(id)(class("LSApplicationWorkspace"), sel("defaultWorkspace")) : 0;
  id all = ws && MSG(bool, SEL)(ws, sel("respondsToSelector:"), sel("allInstalledApplications")) ? MSG(id)(ws, sel("allInstalledApplications")) : 0;
  unsigned long n = isA(all, "NSArray") ? MSG(unsigned long)(all, sel("count")) : 0;
  for (unsigned long i = 0; i < n; i++) {
    id p = MSG(id, unsigned long)(all, sel("objectAtIndex:"), i);
    id exe = MSG(bool, SEL)(p, sel("respondsToSelector:"), sel("bundleExecutable")) ? MSG(id)(p, sel("bundleExecutable")) : 0;
    id name = MSG(bool, SEL)(p, sel("respondsToSelector:"), sel("localizedName")) ? MSG(id)(p, sel("localizedName")) : 0;
    id ident = MSG(bool, SEL)(p, sel("respondsToSelector:"), sel("bundleIdentifier")) ? MSG(id)(p, sel("bundleIdentifier")) : 0;
    if (!isA(exe, "NSString")) continue;
    id x = dict();
    if (isA(name, "NSString")) put(x, "name", name);
    if (isA(ident, "NSString")) put(x, "id", ident);
    MSG(void, id, id)(trafficApps_, sel("setObject:forKey:"), x, exe);
  }
  return trafficApps_;
}
/* The name a person knows a process by: its app's (from the workspace), or one of iOS's own, said in words. */
static const char *OWN_PROCESSES[][2] = {
  {"MobileSafari", "Safari"}, {"com.apple.WebKit.Networking", "Web pages"}, {"nsurlsessiond", "Background downloads"},
  {"apsd", "Apple push"}, {"mDNSResponder", "Name lookups"}, {"identityservicesd", "iMessage and FaceTime"},
  {"imagent", "Messages"}, {"cloudd", "iCloud"}, {"bird", "iCloud Drive"}, {"appstored", "App Store"},
  {"itunesstored", "iTunes Store"}, {"locationd", "Location"}, {"timed", "Clock"}, {"mobileassetd", "iOS updates"},
  {"softwareupdateservicesd", "Software Update"}, {"trustd", "Certificates"}, {"symptomsd", "Network checks"},
  {"parsecd", "Siri and Search"}, {"assistantd", "Siri"}, {"geod", "Maps"}, {"remindd", "Reminders"},
  {"accountsd", "Accounts"}, {"ckdiscretionaryd", "iCloud"}, {"wifid", "Wi-Fi"}, {"PocketGod", "PocketGod"},
};
static void nameApp(id x, const char *process) {
  id s = string(process);
  id known = inDict(appsByExecutable(), s);
  if (known) { put(x, "app", inDict(known, string("name")) ? inDict(known, string("name")) : s); put(x, "id", inDict(known, string("id"))); return; }
  for (unsigned long i = 0; i < sizeof OWN_PROCESSES / sizeof OWN_PROCESSES[0]; i++) {
    const char *a = OWN_PROCESSES[i][0], *p = process;
    while (*a && *a == *p) { a++; p++; }
    if (!*a && !*p) { put(x, "app", string(OWN_PROCESSES[i][1])); return; }
  }
  put(x, "app", s);
}
static double epochMs(double t) { return (t + 978307200.0) * 1000.0; }
static void traffic(id ident, id ask) {
  if (trafficAsk_) return refuse(ident, "The phone is already reading its connections: ask again in a moment.");
  bool fresh = !nstat_;
  if (!trafficStart()) return refuse(ident, trafficWhy_[0] ? trafficWhy_ : "iOS's list of connections didn't open here.");
  trafficAsked_ = now();
  notLater("trafficIdle");
  later("trafficIdle", 600);
  waiting(&trafficAsk_, ident);
  void (*all)(void *, void *) = (void (*)(void *, void *))dlsym(RTLD_DEFAULT, "NStatManagerQueryAllSources");
  void (*descs)(void *, void *) = (void (*)(void *, void *))dlsym(RTLD_DEFAULT, "NStatManagerQueryAllSourcesDescriptions");
  if (!fresh) { if (all) all(nstat_, &queriedBlock_); if (descs) descs(nstat_, &queriedBlock_); }
  double seconds = (double)numberAt(ask, "seconds", 0);
  if (seconds < 0) seconds = 0;
  if (seconds > 30) seconds = 30;
  later("trafficDone", seconds > 0 ? seconds : fresh ? 1.5 : 0.4);
}
static void trafficDone(id self, SEL cmd) {
  (void)self, (void)cmd;
  if (!trafficAsk_) return;
  id d = dict(), list = MSG(id)(class("NSMutableArray"), sel("array")), byPid = dict();
  double t = now();
  for (int i = 0; i < FLOWS; i++) {                 /* (which process each pid is: for a socket made for another) */
    struct flow *f = &flows_[i];
    if (f->used && f->process[0] && f->pid > 0) MSG(void, id, id)(byPid, sel("setObject:forKey:"), string(f->process), count(f->pid));
  }
  int shown = 0;
  for (int i = 0; i < FLOWS && shown < 300; i++) {
    struct flow *f = &flows_[i];
    if (!f->used || !f->seenRemote || !f->rport) continue;
    if (f->gone && t - f->goneAt > 300) { f->used = false; continue; }
    bool loop = (f->remote[0] == '1' && f->remote[1] == '2' && f->remote[2] == '7' && f->remote[3] == '.') || (f->remote[0] == ':' && f->remote[1] == ':' && f->remote[2] == '1' && !f->remote[3]);
    if (loop || (f->remote[0] == '0' && f->remote[1] == '.' ) || (f->remote[0] == ':' && f->remote[1] == ':' && !f->remote[2])) continue;
    id x = dict();
    const char *who = f->process[0] ? f->process : "?";
    id other = f->epid > 0 && f->epid != f->pid ? inDict(byPid, count(f->epid)) : 0;
    if (other) { nameApp(x, MSG(const char *)(other, sel("UTF8String"))); put(x, "via", string(who)); }
    else nameApp(x, who);
    put(x, "process", string(who));
    put(x, "pid", count(f->pid));
    if (f->proto[0]) put(x, "proto", string(f->proto));
    put(x, "address", string(f->remote));
    put(x, "port", count(f->rport));
    if (f->local[0]) { put(x, "local", string(f->local)); put(x, "localPort", count(f->lport)); }
    if (f->state[0]) put(x, "state", string(f->state));
    put(x, "rx", count(f->rx));
    put(x, "tx", count(f->tx));
    put(x, "first", count((long long)epochMs(f->first)));
    put(x, "last", count((long long)epochMs(f->last)));
    put(x, "open", yes(!f->gone));
    MSG(void, id)(list, sel("addObject:"), x);
    shown++;
  }
  put(d, "ok", yes(true));
  put(d, "how", string("connections"));
  put(d, "since", count((long long)epochMs(trafficSince_)));
  put(d, "watching", yes(nstat_ != 0));
  put(d, "flows", list);
  bool any = false;
  for (int i = 0; i < FLOWS && !any; i++) any = flows_[i].used;
  if (!any) put(d, "note", string("iOS has given no connections yet: if it stays so, it may be refusing PocketGod its list."));
  answerOnce(&trafficAsk_, d);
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
    id room = docs ? MSG(id, id, id *)(fileManager(), sel("attributesOfFileSystemForPath:error:"), MSG(id)(docs, sel("path")), (id *)0) : 0;
    if (room) {                                                   /* (0.0.25: the room on the phone, for df) */
      put(d, "free", MSG(id, id)(room, sel("objectForKey:"), string("NSFileSystemFreeSize")));
      put(d, "total", MSG(id, id)(room, sel("objectForKey:"), string("NSFileSystemSize")));
    }
    return answer(ident, d);
  }
  if (is(op, "move") || is(op, "copy")) return twoPaths(ident, op, ask);
  if (is(op, "trash")) return trash(ident, ask);
  if (is(op, "locate")) return locate(ident);
  if (is(op, "sense")) return sense(ident);
  if (is(op, "network")) return network(ident);
  if (is(op, "bluetooth")) return bluetooth(ident, ask);
  if (is(op, "traffic")) return traffic(ident, ask);              /* (0.0.36) */
  if (is(op, "nfc")) return nfc(ident, ask);
  if (is(op, "fetch")) return fetch(ident, ask);
  if (is(op, "notify")) return notify(ident, ask);
  if (is(op, "open")) return openIt(ident, ask);
  if (is(op, "crashes")) return crashes(ident, ask);
  if (is(op, "applook")) return appLook(ident, ask);              /* (0.0.30) */
  id path = said(ask, "path");
  if (!path) path = string("");
  onPath(ident, op, path, ask);
}

/* -- The apps PocketGod houses (0.0.30) ---------------------------------------------------------------------------- */

/*
 * Web apps, each a folder in PocketGod's Apps (docs/apps.md: Apps/<id>/, its app.json, its web files, its data/ and
 * logs/), each run here in a web view of its own: its own configuration and process pool, its pages at an address of
 * their own, pgapp://<id>/..., served from its folder alone (WKURLSchemeHandler: webView:startURLSchemeTask:), so it
 * never sees PocketGod's page, its key, its chats or another app. Its message handler, pgapp, takes what it says to
 * PocketGod (window.pocketgod, the page's src/app-bridge.js: put at the top of each page of it as it is served) and
 * hands it to the page as pgApp(id, said); the page answers in it with eval. The page asks {apps: {op, ...}}:
 *
 *   load {id, entry, script}  its view made (behind the page, out of sight), entry opened in it; script kept, put at
 *                    the top of each of its pages served
 *   show {id, rect}  in front of the page, at rect ({x, y, w, h} in the page's own points: under PocketGod's bar)
 *   hide {}          every app's view behind the page again (each keeps running)
 *   unload {id}      its view let go (an alert of its waiting: answered no)
 *   reload {id}      opened again from its files
 *   eval {id, js}    JavaScript run in it (the page's answers, its asks for agents)
 *   dialog {dialog, yes, text}  the answer to its alert, confirm or prompt, shown by the page
 *   reset {}         none loaded (the page started afresh)
 *
 * And it tells the page pgAppEvent({id, kind, ...}): missing {path, main} (a file asked for that its folder doesn't
 * have), failed {text} (its page didn't open), gone (its web content process stopped: its view let go), dialog
 * {dialog, type: alert | confirm | prompt, text, value}. A picture of it is a files op, applook {app, path}.
 */
#define APPS_MOST 12
typedef struct {
  double width, height;
} Size;                           /* (CGSize) */
static id appViews_;              /* NSMutableDictionary: id -> its web view */
static id appScripts_;            /* id -> the script put in its pages */
static id holderOf(void) { return web_ ? MSG(id)(web_, sel("superview")) : 0; }
static id appViewOf(id ident) { return ident && appViews_ ? MSG(id, id)(appViews_, sel("objectForKey:"), ident) : 0; }
static id appIdOf(id view) {
  if (!view || !appViews_) return 0;
  id keys = MSG(id)(appViews_, sel("allKeys"));
  unsigned long n = MSG(unsigned long)(keys, sel("count"));
  for (unsigned long i = 0; i < n; i++) {
    id k = MSG(id, unsigned long)(keys, sel("objectAtIndex:"), i);
    if (appViewOf(k) == view) return k;
  }
  return 0;
}
static bool appIdOk(id ident) {
  const char *c = ident ? MSG(const char *)(ident, sel("UTF8String")) : 0;
  int n = 0;
  if (!c || !((c[0] >= 'a' && c[0] <= 'z') || (c[0] >= '0' && c[0] <= '9'))) return false;
  for (; c[n]; n++) if (!((c[n] >= 'a' && c[n] <= 'z') || (c[n] >= '0' && c[n] <= '9') || c[n] == '-')) return false;
  return n <= 40;
}

/* To the page: pgAppEvent(event). */
static void appEvent(id event) {
  if (!web_) return;
  id data = MSG(id, id, unsigned long, id *)(class("NSJSONSerialization"), sel("dataWithJSONObject:options:error:"), event, 0, (id *)0);
  if (!data) return;
  id json = MSG(id, id, unsigned long)(MSG(id)(class("NSString"), sel("alloc")), sel("initWithData:encoding:"), data, 4);
  id js = join(join(string("window.pgAppEvent&&pgAppEvent("), json), string(")"));
  release(json);
  MSG(void, id, id)(web_, sel("evaluateJavaScript:completionHandler:"), js, (id)0);
}
static void appSay(id ident, const char *kind, const char *key, id value, const char *key2, id value2) {
  id e = dict();
  put(e, "id", ident);
  put(e, "kind", string(kind));
  if (key) put(e, key, value);
  if (key2) put(e, key2, value2);
  appEvent(e);
}

/* (0.0.37) Its picture for the page: a JPEG of its view as it shows, sent as pgAppEvent({id, kind: look, src}), a data
   URL, for its slot to show while the page's screens slide over it or away from it (the view can't slide with them).
   Taken on look {id} (it has settled in sight) and on hide {look: id} (it goes out of sight: behind the page by then,
   which WKWebView's snapshot draws all the same). Two thirds of its sharpness (seen a moment, sliding); one at a time:
   one asked meanwhile is taken next, and one never answered in 2 seconds (its view let go meanwhile) no longer waited
   for. */
static id slideIdent_, slideNext_;
static double slideAt_;
static double slideNow(void) { return MSG(double)(class("NSDate"), sel("timeIntervalSinceReferenceDate")); }
static void slideTake(id ident);
static void slideTaken(struct block *b, id image, id error) {
  (void)b, (void)error;
  id ident = slideIdent_;
  slideIdent_ = 0;
  if (ident) {
    id (*jpeg)(id, double) = (id (*)(id, double))dlsym(RTLD_DEFAULT, "UIImageJPEGRepresentation");
    id data = image && jpeg ? jpeg(image, 0.62) : 0;
    id text = data ? MSG(id, unsigned long)(data, sel("base64EncodedStringWithOptions:"), 0) : 0;
    if (text) appSay(ident, "look", "src", join(string("data:image/jpeg;base64,"), text), 0, 0);
    release(ident);
  }
  id next = slideNext_;
  slideNext_ = 0;
  if (next) { slideTake(next); release(next); }
}
static struct global slideBlock_ = GLOBAL_BLOCK(slideTaken);
static void slideTake(id ident) {
  id view = appViewOf(ident);
  if (!view) return;
  if (slideIdent_ && slideNow() - slideAt_ < 2) {
    if (slideNext_) release(slideNext_);
    slideNext_ = retain(ident);
    return;
  }
  if (slideIdent_) { release(slideIdent_); slideIdent_ = 0; }
  Rect r = MSG(Rect)(view, sel("bounds"));
  if (r.width < 1 || r.height < 1) return;
  double scale = MSG(double)(view, sel("contentScaleFactor")), width = r.width * 2 / 3;   /* (two-thirds of its sharpness,
                                                     1000 pixels across at most: as on Android, Apps.snapped) */
  if (scale > 0 && width * scale > 1000) width = 1000 / scale;
  id configuration = make("WKSnapshotConfiguration");
  MSG(void, id)(configuration, sel("setSnapshotWidth:"), real(width));
  slideIdent_ = retain(ident);
  slideAt_ = slideNow();
  MSG(void, id, void *)(view, sel("takeSnapshotWithConfiguration:completionHandler:"), configuration, &slideBlock_);
  release(configuration);
}

/* What an app said (its pgapp handler: a JSON string), to the page as pgApp(id, said). */
static void appSaid(id view, id body) {
  id ident = appIdOf(view);
  if (!ident || !web_ || !body || !MSG(bool, id)(body, sel("isKindOfClass:"), class("NSString"))) return;
  id pair = MSG(id)(class("NSMutableArray"), sel("array"));
  MSG(void, id)(pair, sel("addObject:"), ident);
  MSG(void, id)(pair, sel("addObject:"), body);
  id data = MSG(id, id, unsigned long, id *)(class("NSJSONSerialization"), sel("dataWithJSONObject:options:error:"), pair, 0, (id *)0);
  if (!data) return;
  id json = MSG(id, id, unsigned long)(MSG(id)(class("NSString"), sel("alloc")), sel("initWithData:encoding:"), data, 4);
  id js = join(join(string("(function(a){window.pgApp&&pgApp(a[0],a[1])})("), json), string(")"));
  release(json);
  MSG(void, id, id)(web_, sel("evaluateJavaScript:completionHandler:"), js, (id)0);
}

/* Its alert, confirm or prompt: the completion WebKit gives, kept (Block_copy) until the page has the answer. */
struct pending { long n; int type; struct block *done; id view; };
static struct pending dialogs_[APPS_MOST];    /* (0.0.31: one for each app that can run, as Android holds any number; was 4) */
static long dialogCount_;
static void *(*blockCopy_)(const void *);
static void (*blockRelease_)(const void *);
static void finishDialog(struct pending *p, bool yes, id text) {
  struct block *b = p->done;
  p->done = 0;
  p->view = 0;
  if (!b) return;
  if (p->type == 0) ((void (*)(struct block *))b->invoke)(b);
  else if (p->type == 1) ((void (*)(struct block *, bool))b->invoke)(b, yes);
  else ((void (*)(struct block *, id))b->invoke)(b, yes ? (text ? text : string("")) : (id)0);
  if (blockRelease_) blockRelease_(b);
}
static void askDialog(id webView, int type, id text, id value, struct block *done) {
  static const char *types[] = {"alert", "confirm", "prompt"};
  id ident = appIdOf(webView);
  if (!blockCopy_) {
    blockCopy_ = (void *(*)(const void *))dlsym(RTLD_DEFAULT, "_Block_copy");
    blockRelease_ = (void (*)(const void *))dlsym(RTLD_DEFAULT, "_Block_release");
  }
  struct pending *slot = 0;
  for (int i = 0; i < APPS_MOST && ident && blockCopy_; i++) if (!dialogs_[i].done) { slot = &dialogs_[i]; break; }
  if (!slot) {                                    /* (the page's own, or too many at once: answered at once, as before) */
    if (type == 0) ((void (*)(struct block *))done->invoke)(done);
    else if (type == 1) ((void (*)(struct block *, bool))done->invoke)(done, false);
    else ((void (*)(struct block *, id))done->invoke)(done, (id)0);
    return;
  }
  slot->n = ++dialogCount_;
  slot->type = type;
  slot->done = (struct block *)blockCopy_(done);
  slot->view = webView;
  id e = dict();
  put(e, "id", ident);
  put(e, "kind", string("dialog"));
  put(e, "dialog", count(slot->n));
  put(e, "type", string(types[type]));
  put(e, "text", text ? text : string(""));
  put(e, "value", value ? value : string(""));
  appEvent(e);
}
static void jsAlert(id self, SEL cmd, id webView, id message, id frame, struct block *done) {
  (void)self, (void)cmd, (void)frame;
  askDialog(webView, 0, message, 0, done);
}
static void jsConfirm(id self, SEL cmd, id webView, id message, id frame, struct block *done) {
  (void)self, (void)cmd, (void)frame;
  askDialog(webView, 1, message, 0, done);
}
static void jsPrompt(id self, SEL cmd, id webView, id prompt, id given, id frame, struct block *done) {
  (void)self, (void)cmd, (void)frame;
  askDialog(webView, 2, prompt, given, done);
}

/* Its view let go: off the screen, its handler taken off, an alert of its waiting answered no. */
static void appLetGo(id ident) {
  id view = appViewOf(ident);
  if (!view) return;
  for (int i = 0; i < APPS_MOST; i++) if (dialogs_[i].done && dialogs_[i].view == view) finishDialog(&dialogs_[i], false, 0);
  MSG(void)(view, sel("stopLoading"));
  id content = MSG(id)(MSG(id)(view, sel("configuration")), sel("userContentController"));
  MSG(void, id)(content, sel("removeScriptMessageHandlerForName:"), string("pgapp"));
  MSG(void)(view, sel("removeFromSuperview"));
  MSG(void, id)(appViews_, sel("removeObjectForKey:"), ident);
  if (appScripts_) MSG(void, id)(appScripts_, sel("removeObjectForKey:"), ident);
}

/* (0.0.39) An app's start, watched. Its page served (appTask), begun (committed) or loaded means it is under way
   (appMoving_); let through (appDecide) and asked for (loading) are said as steps, and don't. 4 s after a way is tried
   with its page neither served nor begun, what its view and WebKit say goes into its log (appProbe) and it is tried
   the next way (on one iPhone an app's view was made, and then nothing at all happened):
   1 its own pool of web processes, its page asked for at pgapp://<id>/; 2 the pool of PocketGod's page, the same way;
   3 the pool of PocketGod's page, its page given to its view directly (loadData, as PocketGod's own page is), only its
   other files asked for at pgapp://. */
#define APP_WAYS 3
static id appEntries_;        /* ident → its entry (index.html) */
static id appWays_;           /* ident → the way it is being started (1..3) */
static id appMoving_;         /* the apps whose start is under way */
static int appWayOf(id ident) {
  id n = ident && appWays_ ? MSG(id, id)(appWays_, sel("objectForKey:"), ident) : 0;
  return n ? MSG(int)(n, sel("intValue")) : 0;
}
static bool appUnderWay(id ident) { return ident && appMoving_ && MSG(bool, id)(appMoving_, sel("containsObject:"), ident); }
/* Its page's bytes from its folder (its entry), or nil. */
static id appPageData(id ident, id entry) {
  id root = MSG(id, id)(ownApps(), sel("URLByAppendingPathComponent:"), ident);
  id parts = MSG(id)(class("NSMutableArray"), sel("array"));
  id all = MSG(id, id)(entry ? entry : string("index.html"), sel("componentsSeparatedByString:"), string("/"));
  unsigned long n = MSG(unsigned long)(all, sel("count"));
  for (unsigned long i = 0; i < n; i++) {
    id part = MSG(id, unsigned long)(all, sel("objectAtIndex:"), i);
    if (MSG(unsigned long)(part, sel("length"))) MSG(void, id)(parts, sel("addObject:"), part);
  }
  if (!MSG(unsigned long)(parts, sel("count"))) MSG(void, id)(parts, sel("addObject:"), string("index.html"));
  id file = root ? inside(root, parts, 0) : 0;
  return file && there(file) && !isFolder(file) ? MSG(id, id, unsigned long, id *)(class("NSData"), sel("dataWithContentsOfURL:options:error:"), file, 1, (id *)0) : 0;
}
static void appLine(id ident, const char *level, id text);
static id withScript(id data, id script, bool *inIt);
static void appLoadWay(id self, id ident, id entry, id script, int way);
static void appLoad(id self, id ident, id entry, id script) { appLoadWay(self, ident, entry, script, 1); }
static void appLoadWay(id self, id ident, id entry, id script, int way) {
  id holder = holderOf();
  if (!holder || !appIdOk(ident)) return;
  if (!appViews_) appViews_ = make("NSMutableDictionary");          /* (kept for the app's life) */
  if (!appScripts_) appScripts_ = make("NSMutableDictionary");
  if (!appEntries_) appEntries_ = make("NSMutableDictionary");
  if (!appWays_) appWays_ = make("NSMutableDictionary");
  if (!appMoving_) appMoving_ = make("NSMutableSet");
  MSG(id)(ident, sel("retain"));                     /* (appLetGo lets go of what it was kept under) */
  if (entry) MSG(id)(entry, sel("retain"));
  if (script) MSG(id)(script, sel("retain"));
  appLetGo(ident);
  MSG(void, id)(appMoving_, sel("removeObject:"), ident);
  MSG(void, id, id)(appWays_, sel("setObject:forKey:"), count(way), ident);
  MSG(void, id, id)(appEntries_, sel("setObject:forKey:"), entry ? entry : string("index.html"), ident);
  if (MSG(unsigned long)(appViews_, sel("count")) >= APPS_MOST) {
    appSay(ident, "failed", "text", string("Too many apps are running at once: unload one first."), 0, 0);
    goto done;
  }
  MSG(void, id, id)(appScripts_, sel("setObject:forKey:"), script ? script : string(""), ident);
  id configuration = make("WKWebViewConfiguration");
  MSG(void, bool)(configuration, sel("setAllowsInlineMediaPlayback:"), true);
  id shared = way > 1 && web_ ? MSG(id)(MSG(id)(web_, sel("configuration")), sel("processPool")) : 0;
  if (shared) MSG(void, id)(configuration, sel("setProcessPool:"), shared);
  else {
    id pool = make("WKProcessPool");
    MSG(void, id)(configuration, sel("setProcessPool:"), pool);
    release(pool);
  }
  MSG(void, id, id)(configuration, sel("setURLSchemeHandler:forURLScheme:"), self, string("pgapp"));
  id content = MSG(id)(configuration, sel("userContentController"));
  MSG(void, id, id)(content, sel("addScriptMessageHandler:name:"), self, string("pgapp"));
  /* (0.0.38) Its script (PocketGod's part: window.pocketgod) at the start of each of its pages by WebKit itself too, as
     well as put in each page it is served (withScript): run once, by whichever comes first. */
  if (script && MSG(unsigned long)(script, sel("length"))) {
    id part = MSG(id, id, long, bool)(MSG(id)(class("WKUserScript"), sel("alloc")), sel("initWithSource:injectionTime:forMainFrameOnly:"),
                                     script, 0 /* WKUserScriptInjectionTimeAtDocumentStart */, true);
    MSG(void, id)(content, sel("addUserScript:"), part);
    release(part);
  }
  Rect frame = MSG(Rect)(holder, sel("bounds"));
  id view = MSG(id, Rect, id)(MSG(id)((id)&OBJC_CLASS_$_WKWebView, sel("alloc")), sel("initWithFrame:configuration:"), frame, configuration);
  release(configuration);
  MSG(void, bool)(view, sel("setOpaque:"), false);
  MSG(void, id)(view, sel("setBackgroundColor:"), backdrop());
  MSG(void, id)(view, sel("setNavigationDelegate:"), self);
  MSG(void, id)(view, sel("setUIDelegate:"), self);
  if (MSG(bool, SEL)(view, sel("respondsToSelector:"), sel("setInspectable:"))) MSG(void, bool)(view, sel("setInspectable:"), true);
  MSG(void, id, id)(holder, sel("insertSubview:belowSubview:"), view, web_);
  /* (0.0.31) The edge swipe back, over its view as over the page's screens (the page never sees touches on it): Back,
     as Android's Back key gives it (pgBack). */
  id edge = MSG(id, id, SEL)(MSG(id)(class("UIScreenEdgePanGestureRecognizer"), sel("alloc")), sel("initWithTarget:action:"), self, sel("appEdge:"));
  MSG(void, unsigned long)(edge, sel("setEdges:"), 2 /* UIRectEdgeLeft */);
  MSG(void, id)(view, sel("addGestureRecognizer:"), edge);
  /* (its scrolling waits on it, as a navigation controller's edge swipe is given the first say over a scroll view) */
  MSG(void, id)(MSG(id)(MSG(id)(view, sel("scrollView")), sel("panGestureRecognizer")), sel("requireGestureRecognizerToFail:"), edge);
  release(edge);
  MSG(void, id, id)(appViews_, sel("setObject:forKey:"), view, ident);
  release(view);
  /* (0.0.40) Its address, its entry alone percent-encoded. 0.0.30 to 0.0.39 encoded the whole address, its colon too
     ("pgapp%3A//<id>/index.html", as an iPhone 12 on iOS 16.6.1 logged it), so it had no scheme: appDecide took it
     for an address that wasn't its own and turned it away, and its page never loaded, with nothing failing. */
  id path = MSG(id, id)(entry ? entry : string("index.html"), sel("stringByAddingPercentEncodingWithAllowedCharacters:"), MSG(id)(class("NSCharacterSet"), sel("URLPathAllowedCharacterSet")));
  id address = path ? join(join(join(string("pgapp://"), ident), string("/")), path) : 0;
  id url = address ? MSG(id, id)(class("NSURL"), sel("URLWithString:"), address) : 0;
  if (!url) { appSay(ident, "failed", "text", string("Its entry isn't a name a page can have."), 0, 0); goto done; }
  /* (0.0.40) An address that isn't its own (pgapp, its id) fails its start at once, saying so, never silently. */
  if (!is(MSG(id)(url, sel("scheme")), "pgapp") || !MSG(bool, id)(ident, sel("isEqualToString:"), MSG(id)(url, sel("host")))) {
    appSay(ident, "failed", "text", join(join(string("its address came out wrong ("), MSG(id)(url, sel("absoluteString"))), string(")")), 0, 0);
    goto done;
  }
  if (way < APP_WAYS) {
    MSG(id, id)(view, sel("loadRequest:"), MSG(id, id)(class("NSURLRequest"), sel("requestWithURL:"), url));
    appStep(view, ident, "made", string(way == 1 ? "its view made, in a process of its own" : "its view made, in the pool of PocketGod's page"));
  } else {
    id data = appPageData(ident, entry);
    if (!data) { appSay(ident, "missing", "path", entry ? entry : string("index.html"), "main", yes(true)); goto done; }
    bool withPart = false;
    data = withScript(data, script, &withPart);
    appStep(view, ident, "made", string("its view made, in the pool of PocketGod's page, its page to be given to it directly"));
    MSG(id, id, id, id, id)(view, sel("loadData:MIMEType:characterEncodingName:baseURL:"), data, string("text/html"), string("utf-8"), url);
    /* (a line, not a step: only WebKit's own calls put it under way (begun), so that a stall here is said too) */
    appLine(ident, "info", join(join(string("(PocketGod) its page given to its view: "), entry ? entry : string("index.html")),
                                join(join(string(", "), numberText((double)MSG(unsigned long)(data, sel("length")), 0)),
                                     string(withPart ? " bytes, PocketGod's script in it" : " bytes, without PocketGod's script"))));
  }
  say(join(join(string("app started: "), ident), string(way == 1 ? "" : way == 2 ? " (again, in the page's pool)" : " (again, its page given directly)")));
  /* (0.0.39) Watched: 4 s on, if it isn't under way, its state and WebKit's lines to its log, and the next way. */
  id pair[2] = {ident, count(way)};                  /* (arrayWithObjects:count:, never the variadic one) */
  id watched = MSG(id, id *, unsigned long)(class("NSArray"), sel("arrayWithObjects:count:"), pair, 2);
  /* (one watch for each way of each start: one of a start tried again meanwhile, the same way, comes off first) */
  MSG(void, id, SEL, id)(class("NSObject"), sel("cancelPreviousPerformRequestsWithTarget:selector:object:"), self, sel("appStall:"), watched);
  MSG(void, SEL, id, double)(self, sel("performSelector:withObject:afterDelay:"), sel("appStall:"), watched, 4.0);
done:
  release(ident);
  if (entry) release(entry);
  if (script) release(script);
}
/* (0.0.39) 4 s after a way was tried: still not under way, what its view and WebKit say goes into its log, and it is
   tried the next way (the third: its log, and the page's own 15 s, say the rest). */
static void appProbe(id self, id ident, id view, int way);
static void appStall(id self, SEL cmd, id pair) {
  (void)cmd;
  id ident = MSG(id, unsigned long)(pair, sel("objectAtIndex:"), 0);
  int way = MSG(int)(MSG(id, unsigned long)(pair, sel("objectAtIndex:"), 1), sel("intValue"));
  id view = appViewOf(ident);
  if (!view || appWayOf(ident) != way || appUnderWay(ident)) return;     /* (let go, tried again since, or under way) */
  appProbe(self, ident, view, way);
  if (way >= APP_WAYS) return;
  appSay(ident, "note", "text", string(way == 1
      ? "(PocketGod) Its page didn't start loading in 4 seconds: tried again, in the pool of web processes of PocketGod's page."
      : "(PocketGod) Its page didn't start loading in 4 seconds: tried again, its page given to its view directly."), 0, 0);
  id entry = appEntries_ ? MSG(id, id)(appEntries_, sel("objectForKey:"), ident) : 0;
  id script = appScripts_ ? MSG(id, id)(appScripts_, sel("objectForKey:"), ident) : 0;
  appLoadWay(self, ident, entry, script, way + 1);
}
/* (0.0.33) The page's own web view, seen through where the page draws nothing (true: a hole it leaves over an app's
   view under it, while one of its sheets is up over the app), or the phone's backdrop behind it (false). */
static void seeThrough(bool clear) {
  if (!web_) return;
  id color = clear ? MSG(id)(class("UIColor"), sel("clearColor")) : backdrop();
  MSG(void, id)(web_, sel("setBackgroundColor:"), color);
  MSG(void, id)(MSG(id)(web_, sel("scrollView")), sel("setBackgroundColor:"), color);
}
static void appsAsked(id self, id ask) {
  id op = said(ask, "op");
  id ident = said(ask, "id");
  id holder = holderOf();
  if (is(op, "load")) return appLoad(self, ident, said(ask, "entry"), said(ask, "script"));
  /* show: over the page, at its slot. under (0.0.33): under the page at its slot, nearest it of the apps' views there,
     the page seen through where it leaves a hole (a sheet of PocketGod's over it). hide: under the page, the page
     drawn whole over it. */
  if (is(op, "show") || is(op, "under")) {
    id view = appViewOf(ident);
    id rect = MSG(id, id)(ask, sel("objectForKey:"), string("rect"));
    if (!view || !holder || !rect || !MSG(bool, id)(rect, sel("isKindOfClass:"), class("NSDictionary"))) return;
    Rect r = {numberAt(rect, "x", 0), numberAt(rect, "y", 0), numberAt(rect, "w", 0), numberAt(rect, "h", 0)};
    if (r.width < 1 || r.height < 1) return;
    id keys = MSG(id)(appViews_, sel("allKeys"));
    unsigned long n = MSG(unsigned long)(keys, sel("count"));
    for (unsigned long i = 0; i < n; i++) {
      id other = appViewOf(MSG(id, unsigned long)(keys, sel("objectAtIndex:"), i));
      if (other != view) MSG(void, id, id)(holder, sel("insertSubview:belowSubview:"), other, web_);
    }
    MSG(void, Rect)(view, sel("setFrame:"), r);
    if (is(op, "under")) {
      MSG(void, id, id)(holder, sel("insertSubview:belowSubview:"), view, web_);
      seeThrough(true);
      return;
    }
    MSG(void, id)(holder, sel("bringSubviewToFront:"), view);
    seeThrough(false);
    return;
  }
  if (is(op, "hide")) {
    seeThrough(false);
    if (!appViews_ || !holder) return;
    id keys = MSG(id)(appViews_, sel("allKeys"));
    unsigned long n = MSG(unsigned long)(keys, sel("count"));
    for (unsigned long i = 0; i < n; i++) MSG(void, id, id)(holder, sel("insertSubview:belowSubview:"), appViewOf(MSG(id, unsigned long)(keys, sel("objectAtIndex:"), i)), web_);
    id look = said(ask, "look");                     /* (0.0.37: going out of sight as a screen moves: its picture) */
    if (look) slideTake(look);
    return;
  }
  if (is(op, "look")) return slideTake(ident);       /* (0.0.37: settled in sight: its picture, ready for a slide) */
  if (is(op, "unload")) return appLetGo(ident);
  if (is(op, "reload")) { id v = appViewOf(ident); if (v) MSG(id)(v, sel("reloadFromOrigin")); return; }
  if (is(op, "eval")) {
    id v = appViewOf(ident);
    id js = said(ask, "js");
    if (v && js) MSG(void, id, id)(v, sel("evaluateJavaScript:completionHandler:"), js, (id)0);
    return;
  }
  if (is(op, "dialog")) {
    long n = (long)numberAt(ask, "dialog", -1);
    bool yesNow = false;
    yesFor(ask, "yes", &yesNow);
    for (int i = 0; i < APPS_MOST; i++) if (dialogs_[i].done && dialogs_[i].n == n) finishDialog(&dialogs_[i], yesNow, said(ask, "text"));
    return;
  }
  if (is(op, "reset")) {
    seeThrough(false);
    if (!appViews_) return;
    id keys = MSG(id)(MSG(id)(appViews_, sel("allKeys")), sel("copy"));
    unsigned long n = MSG(unsigned long)(keys, sel("count"));
    for (unsigned long i = 0; i < n; i++) appLetGo(MSG(id, unsigned long)(keys, sel("objectAtIndex:"), i));
    release(keys);
  }
}

/* What a file is, by its name's end, as a browser wants to be told. */
static const char *fileKind(id ext) {
  static const char *kinds[][2] = {
    {"html", "text/html; charset=utf-8"}, {"htm", "text/html; charset=utf-8"}, {"js", "text/javascript; charset=utf-8"},
    {"mjs", "text/javascript; charset=utf-8"}, {"css", "text/css; charset=utf-8"}, {"json", "application/json; charset=utf-8"},
    {"txt", "text/plain; charset=utf-8"}, {"md", "text/plain; charset=utf-8"}, {"csv", "text/csv; charset=utf-8"},
    {"xml", "application/xml"}, {"svg", "image/svg+xml"}, {"png", "image/png"}, {"jpg", "image/jpeg"}, {"jpeg", "image/jpeg"},
    {"gif", "image/gif"}, {"webp", "image/webp"}, {"ico", "image/x-icon"}, {"wasm", "application/wasm"},
    {"mp3", "audio/mpeg"}, {"m4a", "audio/mp4"}, {"wav", "audio/wav"}, {"ogg", "audio/ogg"}, {"mp4", "video/mp4"},
    {"webm", "video/webm"}, {"woff", "font/woff"}, {"woff2", "font/woff2"}, {"ttf", "font/ttf"}, {"otf", "font/otf"},
    {"glb", "model/gltf-binary"}, {"gltf", "model/gltf+json"}};
  id e = ext ? MSG(id)(ext, sel("lowercaseString")) : 0;
  for (unsigned long i = 0; e && i < sizeof(kinds) / sizeof(kinds[0]); i++) if (is(e, kinds[i][0])) return kinds[i][1];
  return "application/octet-stream";
}
/* Where in a page its script goes: just inside its <head> (or <html>), else at its very start. */
static unsigned long tagEnd(id text, const char *tag) {
  unsigned long len = MSG(unsigned long)(text, sel("length")), from = 0;
  for (int k = 0; k < 64 && from < len; k++) {
    Range r = MSG(Range, id, unsigned long, Range)(text, sel("rangeOfString:options:range:"), string(tag), 1 /* NSCaseInsensitiveSearch */, (Range){from, len - from});
    if (r.location == (unsigned long)0x7fffffffffffffffL || r.length == 0) return 0;
    unsigned long after = r.location + r.length;
    unsigned short next = after < len ? MSG(unsigned short, unsigned long)(text, sel("characterAtIndex:"), after) : 0;
    if (next == '>' || next == ' ' || next == '\n' || next == '\r' || next == '\t') {
      Range close = MSG(Range, id, unsigned long, Range)(text, sel("rangeOfString:options:range:"), string(">"), 0, (Range){after, len - after});
      return close.location == (unsigned long)0x7fffffffffffffffL ? 0 : close.location + 1;
    }
    from = after;
  }
  return 0;
}
static id withScript(id data, id script, bool *inIt) {
  if (inIt) *inIt = false;
  if (!script || !MSG(unsigned long)(script, sel("length"))) return data;
  id text = MSG(id, id, unsigned long)(MSG(id)(class("NSString"), sel("alloc")), sel("initWithData:encoding:"), data, 4);
  if (!text) return data;
  if (inIt) *inIt = true;
  unsigned long at = tagEnd(text, "<head");
  if (!at) at = tagEnd(text, "<html");
  id tag = join(join(string("<script>"), script), string("</script>"));
  id whole = MSG(id, Range, id)(text, sel("stringByReplacingCharactersInRange:withString:"), (Range){at, 0}, tag);
  release(text);
  return MSG(id, unsigned long)(whole, sel("dataUsingEncoding:"), 4);
}
static void respond(id task, id url, long status, const char *kind, id data) {
  id headers = dict();
  put(headers, "Content-Type", string(kind));
  put(headers, "Content-Length", numberText((double)MSG(unsigned long)(data, sel("length")), 0));
  put(headers, "Cache-Control", string("no-store"));
  id r = MSG(id, id, long, id, id)(MSG(id)(class("NSHTTPURLResponse"), sel("alloc")), sel("initWithURL:statusCode:HTTPVersion:headerFields:"), url, status, string("HTTP/1.1"), headers);
  MSG(void, id)(task, sel("didReceiveResponse:"), r);
  release(r);
  MSG(void, id)(task, sel("didReceiveData:"), data);
  MSG(void)(task, sel("didFinish"));
}
/* WKURLSchemeHandler webView:startURLSchemeTask: — a file of an app, from its own folder alone, for its own view. */
static void appTask(id self, SEL cmd, id webView, id task) {
  (void)self, (void)cmd;
  id request = MSG(id)(task, sel("request"));
  id url = MSG(id)(request, sel("URL"));
  id ident = appIdOf(webView);
  id host = MSG(id)(url, sel("host"));
  id path = MSG(id)(url, sel("path"));
  bool main = MSG(bool, id)(url, sel("isEqual:"), MSG(id)(request, sel("mainDocumentURL")));
  id nothing = MSG(id, unsigned long)(string("Not in this app's folder."), sel("dataUsingEncoding:"), 4);
  if (!ident || !host || !MSG(bool, id)(MSG(id)(host, sel("lowercaseString")), sel("isEqualToString:"), ident)) {
    respond(task, url, 403, "text/plain; charset=utf-8", nothing);       /* (another app's files: never) */
    return;
  }
  id parts = MSG(id)(class("NSMutableArray"), sel("array"));
  id all = MSG(id, id)(path ? path : string("/"), sel("componentsSeparatedByString:"), string("/"));
  unsigned long n = MSG(unsigned long)(all, sel("count"));
  for (unsigned long i = 0; i < n; i++) {
    id part = MSG(id, unsigned long)(all, sel("objectAtIndex:"), i);
    if (MSG(unsigned long)(part, sel("length"))) MSG(void, id)(parts, sel("addObject:"), part);
  }
  if (!MSG(unsigned long)(parts, sel("count"))) MSG(void, id)(parts, sel("addObject:"), string("index.html"));
  id root = MSG(id, id)(ownApps(), sel("URLByAppendingPathComponent:"), ident);
  id file = root ? inside(root, parts, 0) : 0;
  id data = file && there(file) && !isFolder(file) ? MSG(id, id, unsigned long, id *)(class("NSData"), sel("dataWithContentsOfURL:options:error:"), file, 1, (id *)0) : 0;
  if (!data) {
    respond(task, url, 404, "text/plain; charset=utf-8", nothing);
    appSay(ident, "missing", "path", MSG(id, id)(parts, sel("componentsJoinedByString:"), string("/")), "main", yes(main));
    return;
  }
  const char *kind = fileKind(MSG(id)(file, sel("pathExtension")));
  bool page = kind[0] == 't' && kind[5] == 'h', withPart = false;
  if (page) data = withScript(data, appScripts_ ? MSG(id, id)(appScripts_, sel("objectForKey:"), ident) : 0, &withPart);
  respond(task, url, 200, kind, data);
  if (main) {                                       /* (0.0.38: its start, step by step) */
    id what = join(join(join(string("its page served: "), MSG(id, id)(parts, sel("componentsJoinedByString:"), string("/"))), string(", ")),
                   join(numberText((double)MSG(unsigned long)(data, sel("length")), 0), string(" bytes")));
    what = join(what, string(!page ? ", not a page" : withPart ? ", PocketGod's script in it" : ", without PocketGod's script"));
    appStep(webView, ident, "served", what);
  }
}
/* (0.0.38) A step of an app's start, to the page: pgAppEvent({id, kind: step, step, text}); its logs say each. (0.0.39)
   Its page served, begun or loaded puts its start under way (appStall leaves it be): made, allowed and asking don't. */
static void appStep(id webView, id ident, const char *step, id text) {
  id who = ident ? ident : appIdOf(webView);
  if (!who) return;
  bool moving = step[0] == 's' /* served */ || step[0] == 'b' /* begun */ || step[0] == 'l' /* loaded */;
  if (appMoving_ && moving) MSG(void, id)(appMoving_, sel("addObject:"), who);
  appSay(who, "step", "step", string(step), "text", text);
}
/* (0.0.39) A line for its log alone, from PocketGod: pgAppEvent({id, kind: line, level, text}). */
static void appLine(id ident, const char *level, id text) {
  if (ident && text) appSay(ident, "line", "level", string(level), "text", text);
}
/* (0.0.39) WebKit's own lines in this app's process, the last `seconds` of them (OSLog's store of the current process,
   iOS 15 and on, no entitlement asked), `most` at most, the newest last: "<category>: <message>". (0.0.40) Not those
   about PocketGod's own page's web process (pagePid: its activity for each call into the page, many a second, filled
   all 60 on an iPhone), and never on the main thread: reading the store took 13 s there (appEngineLines). */
static id webkitLines(double seconds, unsigned long most, int pagePid) {
  id out = MSG(id)(class("NSMutableArray"), sel("array"));
  if (!framework("/System/Library/Frameworks/OSLog.framework/OSLog")) return out;
  id store = class("OSLogStore");
  if (!store || !MSG(bool, SEL)(store, sel("respondsToSelector:"), sel("storeWithScope:error:"))) return out;
  id error = 0;
  store = MSG(id, long, id *)(store, sel("storeWithScope:error:"), 1 /* OSLogStoreCurrentProcessIdentifier */, &error);
  if (!store) return out;
  id since = MSG(id, double)(class("NSDate"), sel("dateWithTimeIntervalSinceNow:"), -seconds);
  id position = MSG(id, id)(store, sel("positionWithDate:"), since);
  id which = MSG(id, id, id)(class("NSPredicate"), sel("predicateWithFormat:argumentArray:"), string("subsystem BEGINSWITH 'com.apple.WebKit'"), (id)0);
  id entries = MSG(id, unsigned long, id, id, id *)(store, sel("entriesEnumeratorWithOptions:position:predicate:error:"), 0, position, which, &error);
  id pageTag = pagePid ? join(string("[PID="), numberText(pagePid, 0)) : 0;
  id pageOne = pageTag ? join(pageTag, string("]")) : 0, pageMore = pageTag ? join(pageTag, string(",")) : 0;
  for (id e; entries && (e = MSG(id)(entries, sel("nextObject"))); ) {
    id message = MSG(id)(e, sel("composedMessage"));
    if (!message) continue;
    if (pageTag && (MSG(bool, id)(message, sel("containsString:"), pageOne) || MSG(bool, id)(message, sel("containsString:"), pageMore))) continue;
    id category = MSG(bool, SEL)(e, sel("respondsToSelector:"), sel("category")) ? MSG(id)(e, sel("category")) : 0;
    id line = category ? join(join(category, string(": ")), message) : message;
    if (MSG(unsigned long)(line, sel("length")) > 400) line = MSG(id, unsigned long)(line, sel("substringToIndex:"), 400);
    MSG(void, id)(out, sel("addObject:"), line);
    if (MSG(unsigned long)(out, sel("count")) > most) MSG(void, unsigned long)(out, sel("removeObjectAtIndex:"), 0);
  }
  return out;
}
/* (0.0.39) What an app's view is doing (loading, how far, at what address, its web process and the page's), and what
   WebKit said in the last 6 seconds: to its log, when its start isn't under way 4 s after a way was tried. (0.0.40)
   Its state at once; WebKit's lines from a thread of their own, to its log when read (appEngineLines, appEngineSaid),
   while the next way is tried. */
static void appProbe(id self, id ident, id view, int way) {
  bool loading = MSG(bool)(view, sel("isLoading"));
  double progress = MSG(double)(view, sel("estimatedProgress"));
  id url = MSG(id)(view, sel("URL"));
  int pid = 0, pagePid = 0;
  if (MSG(bool, SEL)(view, sel("respondsToSelector:"), sel("_webProcessIdentifier"))) pid = MSG(int)(view, sel("_webProcessIdentifier"));
  if (web_ && MSG(bool, SEL)(web_, sel("respondsToSelector:"), sel("_webProcessIdentifier"))) pagePid = MSG(int)(web_, sel("_webProcessIdentifier"));
  id said = join(join(string("after 4 s, way "), numberText(way, 0)), string(loading ? ": loading" : ": not loading"));
  said = join(join(join(said, string(", ")), numberText(progress * 100, 0)), string("% done, at "));
  said = join(said, url ? MSG(id)(url, sel("absoluteString")) : string("no address yet"));
  said = join(join(said, string(", its web process ")), pid ? numberText(pid, 0) : string("none yet"));
  said = join(join(join(said, string(" (PocketGod's page's: ")), pagePid ? numberText(pagePid, 0) : string("none")), string(")"));
  appLine(ident, "warn", join(string("(PocketGod) "), said));
  id ask[2] = {ident, count(pagePid)};
  MSG(void, SEL, id)(self, sel("performSelectorInBackground:withObject:"), sel("appEngineLines:"),
                     MSG(id, id *, unsigned long)(class("NSArray"), sel("arrayWithObjects:count:"), ask, 2));
}
/* (0.0.40) On a thread of its own (performSelectorInBackground): WebKit's lines of the last 6 seconds, then back to the
   main thread with them (appEngineSaid). Its own pool for what it makes, as a thread of its own has none. */
static void appEngineLines(id self, SEL cmd, id ask) {
  (void)cmd;
  id pool = MSG(id)(MSG(id)(class("NSAutoreleasePool"), sel("alloc")), sel("init"));
  id ident = MSG(id, unsigned long)(ask, sel("objectAtIndex:"), 0);
  int pagePid = MSG(int)(MSG(id, unsigned long)(ask, sel("objectAtIndex:"), 1), sel("intValue"));
  id said[2] = {ident, webkitLines(6.0, 60, pagePid)};
  MSG(void, SEL, id, bool)(self, sel("performSelectorOnMainThread:withObject:waitUntilDone:"), sel("appEngineSaid:"),
                           MSG(id, id *, unsigned long)(class("NSArray"), sel("arrayWithObjects:count:"), said, 2), false);
  MSG(void)(pool, sel("drain"));
}
static void appEngineSaid(id self, SEL cmd, id said) {
  (void)self, (void)cmd;
  id ident = MSG(id, unsigned long)(said, sel("objectAtIndex:"), 0), lines = MSG(id, unsigned long)(said, sel("objectAtIndex:"), 1);
  unsigned long n = MSG(unsigned long)(lines, sel("count"));
  if (!n) appLine(ident, "info", string("(PocketGod) WebKit said nothing in those 6 seconds (or its lines couldn't be read)."));
  for (unsigned long i = 0; i < n; i++)
    appLine(ident, "info", join(string("(WebKit) "), MSG(id, unsigned long)(lines, sel("objectAtIndex:"), i)));
}
static void appTaskStop(id self, SEL cmd, id webView, id task) { (void)self, (void)cmd, (void)webView, (void)task; }

/* (0.0.31) An edge swipe ended over an app's view: Back, as the page has it (a sheet put away, else a screen back). */
static void appEdge(id self, SEL cmd, id recognizer) {
  (void)self, (void)cmd;
  if (MSG(long)(recognizer, sel("state")) != 3 /* UIGestureRecognizerStateEnded */ || !web_) return;
  MSG(void, id, id)(web_, sel("evaluateJavaScript:completionHandler:"), string("window.pgBack&&pgBack()"), (id)0);
}
/* (0.0.31) WKUIDelegate webView:createWebViewWithConfiguration:forNavigationAction:windowFeatures: — an app's
   window.open, or a link with a target of its own, goes where it points in the app's own view, as Android's web views
   take it (one window each): appDecide below then keeps the app's own pages there and sends a link out to the app the
   phone has for it. No new view either way, and nothing for about:blank; PocketGod's own page is unchanged (nil). */
static id appNewWindow(id self, SEL cmd, id webView, id configuration, id action, id features) {
  (void)self, (void)cmd, (void)configuration, (void)features;
  id request = action ? MSG(id)(action, sel("request")) : 0;
  id url = request ? MSG(id)(request, sel("URL")) : 0;
  id scheme = url ? MSG(id)(url, sel("scheme")) : 0;
  if (appIdOf(webView) && scheme && !is(scheme, "about")) MSG(id, id)(webView, sel("loadRequest:"), request);
  return 0;
}

/* An app's view asks to go somewhere: its own pages, about:, blob: and data: stay in it, and frames inside it load what
   they load; anything else its whole view would go to (a link out) opens in the app the phone has for it. */
static bool appDecide(id webView, id action, struct block *decided) {
  id ident = appIdOf(webView);
  if (!ident) return false;
  id url = MSG(id)(MSG(id)(action, sel("request")), sel("URL"));
  id scheme = MSG(id)(url, sel("scheme")), host = MSG(id)(url, sel("host"));
  id target = MSG(id)(action, sel("targetFrame"));
  bool own = is(scheme, "pgapp") && host && MSG(bool, id)(MSG(id)(host, sel("lowercaseString")), sel("isEqualToString:"), ident);
  bool here = own || is(scheme, "about") || is(scheme, "blob") || is(scheme, "data") || (target && !MSG(bool)(target, sel("isMainFrame")));
  /* (0.0.39) Its own page, in its own frame: let through (a step of its start); anything else sent out: said in its log. */
  if (own && (!target || MSG(bool)(target, sel("isMainFrame")))) appStep(webView, ident, "allowed", join(string("its page let through: "), MSG(id)(url, sel("absoluteString"))));
  if (!here) appLine(ident, "info", join(string("(PocketGod) not for its view, so sent to the phone's own app for it: "), url ? MSG(id)(url, sel("absoluteString")) : string("an address it couldn't read")));
  /* (0.0.40) Its own page turned away before its start is under way: the start can't go on, so it fails at once. */
  if (!here && (!target || MSG(bool)(target, sel("isMainFrame"))) && !appUnderWay(ident))
    appSay(ident, "failed", "text", join(join(string("its page was turned away ("), url ? MSG(id)(url, sel("absoluteString")) : string("no address")), string(")")), 0, 0);
  if (!here && url) MSG(void, id, id, id)(MSG(id)(class("UIApplication"), sel("sharedApplication")), sel("openURL:options:completionHandler:"), url, MSG(id)(class("NSDictionary"), sel("dictionary")), (id)0);
  DECIDE(decided, here ? 1 : 0);
  return true;
}
/* An app's page didn't open, or its web content process stopped (its view let go: opened again, it starts afresh). */
static bool appEnded(id webView, id error, bool gone) {
  id ident = appIdOf(webView);
  if (!ident) return false;
  if (gone) {
    MSG(id)(ident, sel("retain"));
    appLetGo(ident);
    appSay(ident, "gone", 0, 0, 0, 0);
    release(ident);
  } else {
    appSay(ident, "failed", "text", error ? MSG(id)(error, sel("localizedDescription")) : string("no reason given"), 0, 0);
  }
  return true;
}

/* applook {app, path}: a picture of a running app, as it shows (WKWebView's snapshot, behind the page or not), as a PNG
   at path (in its folder); {path, width, height, size}. One at a time. */
static id lookIdent_, lookUrl_, lookPath_;
static void appLooked(struct block *b, id image, id error) {
  (void)b, (void)error;
  id ident = lookIdent_, url = lookUrl_, path = lookPath_;
  lookIdent_ = lookUrl_ = lookPath_ = 0;
  if (!ident) return;
  id (*png)(id) = (id (*)(id))dlsym(RTLD_DEFAULT, "UIImagePNGRepresentation");
  id data = image && png ? png(image) : 0;
  if (!data || !MSG(bool, id, bool)(data, sel("writeToURL:atomically:"), url, true)) refuse(ident, "Its picture couldn't be taken.");
  else {
    Size s = MSG(Size)(image, sel("size"));
    double scale = MSG(double)(image, sel("scale"));
    id d = dict();
    put(d, "ok", yes(true));
    put(d, "path", path);
    put(d, "width", count((long long)(s.width * scale)));
    put(d, "height", count((long long)(s.height * scale)));
    put(d, "size", count((long long)MSG(unsigned long)(data, sel("length"))));
    answer(ident, d);
  }
  release(ident);
  release(url);
  release(path);
}
static struct global lookedBlock_ = GLOBAL_BLOCK(appLooked);
static void appLook(id ident, id ask) {
  id app = said(ask, "app");
  id view = appViewOf(app);
  if (!view) return refuse(ident, "It isn't running: open it first.");
  if (lookIdent_) return refuse(ident, "Another picture is being taken: ask again in a moment.");
  const char *why = 0;
  id parts = 0;
  bool writable = false;
  id path = said(ask, "path");
  id url = where(path, true, &parts, &writable, &why);
  if (!url || !MSG(bool, id)(path, sel("hasPrefix:"), join(join(string("Apps/"), app), string("/")))) return refuse(ident, why ? why : "Its picture goes in its own folder.");
  MSG(bool, id, bool, id, id *)(fileManager(), sel("createDirectoryAtURL:withIntermediateDirectories:attributes:error:"), MSG(id)(url, sel("URLByDeletingLastPathComponent")), true, (id)0, (id *)0);
  lookIdent_ = retain(ident);
  lookUrl_ = retain(url);
  lookPath_ = retain(path);
  MSG(void, id, void *)(view, sel("takeSnapshotWithConfiguration:completionHandler:"), (id)0, &lookedBlock_);
}

/* (0.0.38) UIWindowSceneDelegate stateRestorationActivityForScene: — what iOS keeps with PocketGod's scene when it goes
   to the background. If iOS ends PocketGod there and it is opened again from the app switcher, the scene comes back
   with it (connected: restored_), and its page's launch picture shows still. Closed in the app switcher, its scene goes
   with it: opened after that, or for the first time, the picture plays. */
static id kept_;
static id keepScene(id self, SEL cmd, id scene) {
  (void)self, (void)cmd, (void)scene;
  if (!kept_) kept_ = MSG(id, id)(MSG(id)(class("NSUserActivity"), sel("alloc")), sel("initWithActivityType:"), string("app.pocketgod.PocketGod.open"));
  return kept_;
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
  class_addMethod(delegate, sel("noteGo:"), (IMP)noteGo, "v@:@");
  class_addMethod(delegate, sel("userNotificationCenter:willPresentNotification:withCompletionHandler:"), (IMP)noteShow, "v@:@@@?");
  class_addMethod(delegate, sel("userNotificationCenter:didReceiveNotificationResponse:withCompletionHandler:"), (IMP)noteTapped, "v@:@@@?");
  conform(delegate, "UIApplicationDelegate");
  conform(delegate, "UNUserNotificationCenterDelegate");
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
  class_addMethod(scene, sel("stateRestorationActivityForScene:"), (IMP)keepScene, "@@:@");          /* (0.0.38) */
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
  class_addMethod(scene, sel("appEdge:"), (IMP)appEdge, "v@:@");                                   /* (0.0.31) */
  class_addMethod(scene, sel("webView:createWebViewWithConfiguration:forNavigationAction:windowFeatures:"), (IMP)appNewWindow, "@@:@@@@");
  /* (0.0.25) The phone itself: where it is and its compass, its senses gathered, a web request, the camera and mic. */
  class_addMethod(scene, sel("locationManagerDidChangeAuthorization:"), (IMP)placeLet, "v@:@");
  class_addMethod(scene, sel("locationManager:didUpdateLocations:"), (IMP)placeFound, "v@:@@");
  class_addMethod(scene, sel("locationManager:didFailWithError:"), (IMP)placeFailed, "v@:@@");
  class_addMethod(scene, sel("locationManager:didUpdateHeading:"), (IMP)headed, "v@:@@");
  class_addMethod(scene, sel("placeLate"), (IMP)placeLate, "v@:");
  class_addMethod(scene, sel("sensed"), (IMP)sensed, "v@:");
  /* (0.0.26) Steps, Bluetooth and NFC, their frameworks loaded when first asked for. */
  class_addMethod(scene, sel("stepsGot:"), (IMP)stepsGot, "v@:@");
  class_addMethod(scene, sel("centralManagerDidUpdateState:"), (IMP)bleState, "v@:@");
  class_addMethod(scene, sel("centralManager:didDiscoverPeripheral:advertisementData:RSSI:"), (IMP)bleFound, "v@:@@@@");
  class_addMethod(scene, sel("bleDone"), (IMP)bleDone, "v@:");
  class_addMethod(scene, sel("networkDone"), (IMP)networkDone, "v@:");
  class_addMethod(scene, sel("trafficDone"), (IMP)trafficDone, "v@:");                             /* (0.0.36) */
  class_addMethod(scene, sel("trafficIdle"), (IMP)trafficIdle, "v@:");
  class_addMethod(scene, sel("bleLate"), (IMP)bleLate, "v@:");
  class_addMethod(scene, sel("readerSession:didDetectNDEFs:"), (IMP)nfcRead, "v@:@@");
  class_addMethod(scene, sel("readerSession:didInvalidateWithError:"), (IMP)nfcGone, "v@:@@");
  class_addMethod(scene, sel("readerSessionDidBecomeActive:"), (IMP)nfcActive, "v@:@");
  class_addMethod(scene, sel("URLSession:dataTask:didReceiveData:"), (IMP)fetchGot, "v@:@@@");
  class_addMethod(scene, sel("URLSession:task:didCompleteWithError:"), (IMP)fetchDone, "v@:@@@");
  class_addMethod(scene, sel("webView:requestMediaCapturePermissionForOrigin:initiatedByFrame:type:decisionHandler:"), (IMP)capture, "v@:@@@q@?");
  /* (0.0.30) The apps PocketGod houses: their files, from their own folders; their alerts, in the page's sheet. */
  class_addMethod(scene, sel("webView:startURLSchemeTask:"), (IMP)appTask, "v@:@@");
  class_addMethod(scene, sel("appStall:"), (IMP)appStall, "v@:@");                                  /* (0.0.39) */
  class_addMethod(scene, sel("appEngineLines:"), (IMP)appEngineLines, "v@:@");                      /* (0.0.40) */
  class_addMethod(scene, sel("appEngineSaid:"), (IMP)appEngineSaid, "v@:@");
  class_addMethod(scene, sel("webView:stopURLSchemeTask:"), (IMP)appTaskStop, "v@:@@");
  class_addMethod(scene, sel("webView:runJavaScriptAlertPanelWithMessage:initiatedByFrame:completionHandler:"), (IMP)jsAlert, "v@:@@@@?");
  class_addMethod(scene, sel("webView:runJavaScriptConfirmPanelWithMessage:initiatedByFrame:completionHandler:"), (IMP)jsConfirm, "v@:@@@@?");
  class_addMethod(scene, sel("webView:runJavaScriptTextInputPanelWithPrompt:defaultText:initiatedByFrame:completionHandler:"), (IMP)jsPrompt, "v@:@@@@@?");
  conform(scene, "CLLocationManagerDelegate");
  conform(scene, "NSURLSessionDataDelegate");
  conform(scene, "UIWindowSceneDelegate");
  conform(scene, "WKNavigationDelegate");
  conform(scene, "WKScriptMessageHandler");
  conform(scene, "WKUIDelegate");
  conform(scene, "WKURLSchemeHandler");
  objc_registerClassPair(scene);

  id name = MSG(id, const char *)(MSG(id)(class("NSString"), sel("alloc")), sel("initWithUTF8String:"), "PGAppDelegate");
  return UIApplicationMain(argc, argv, 0, name);
}

/* (0.0.28) The phone's crash reports, for agents (a crash of an app they made, say): iOS keeps them in a folder outside
   PocketGod's sandbox, which TrollStore's read-only exception opens to it alone
   (com.apple.security.exception.files.absolute-path.read-only: ios/trollstore-build.entitlements). With no name: each
   report, newest first ({name, size, at}; those whose name holds `app`, when given). With a name: its text (200 KB at
   most). Nothing there can be changed. */
#define CRASH_DIR "/private/var/mobile/Library/Logs/CrashReporter"
#define CRASH_NONE "PocketGod can't read the phone's crash reports here (installed without TrollStore? Its entitlement opens them)."
static void crashes(id ident, id ask) {
  id dir = string(CRASH_DIR);
  id name = said(ask, "name");
  id fm = fileManager();
  if (name && MSG(unsigned long)(name, sel("length"))) {
    const char *n = MSG(const char *)(name, sel("UTF8String"));
    for (const char *c = n; *c; c++) if (*c == '/') return refuse(ident, "A report's name, as the list gives it.");
    id full = MSG(id, id)(dir, sel("stringByAppendingPathComponent:"), name);
    id text = MSG(id, id, unsigned long, id *)(class("NSString"), sel("stringWithContentsOfFile:encoding:error:"), full, 4 /* UTF-8 */, (id *)0);
    if (!text) return refuse(ident, MSG(bool, id)(fm, sel("fileExistsAtPath:"), full) ? CRASH_NONE : "No such report: crashes lists them.");
    unsigned long most = 200000, len = MSG(unsigned long)(text, sel("length"));
    id d = dict();
    put(d, "ok", yes(true));
    put(d, "name", name);
    put(d, "text", len > most ? MSG(id, unsigned long)(text, sel("substringToIndex:"), most) : text);
    put(d, "cut", yes(len > most));
    return answer(ident, d);
  }
  id err = 0;
  id all = MSG(id, id, id *)(fm, sel("subpathsOfDirectoryAtPath:error:"), dir, &err);
  if (!all) return refuse(ident, CRASH_NONE);
  id app = said(ask, "app");
  id list = MSG(id)(class("NSMutableArray"), sel("array"));
  unsigned long n = MSG(unsigned long)(all, sel("count"));
  for (unsigned long i = 0; i < n; i++) {
    id rel = MSG(id, unsigned long)(all, sel("objectAtIndex:"), i);
    id ext = MSG(id)(rel, sel("pathExtension"));
    if (!MSG(bool, id)(ext, sel("isEqualToString:"), string("ips")) && !MSG(bool, id)(ext, sel("isEqualToString:"), string("crash"))
        && !MSG(bool, id)(ext, sel("isEqualToString:"), string("txt"))) continue;
    if (app && MSG(unsigned long)(app, sel("length"))
        && !MSG(bool, id)(MSG(id)(rel, sel("lowercaseString")), sel("containsString:"), MSG(id)(app, sel("lowercaseString")))) continue;
    id at = MSG(id, id, id *)(fm, sel("attributesOfItemAtPath:error:"), MSG(id, id)(dir, sel("stringByAppendingPathComponent:"), rel), (id *)0);
    if (!at) continue;
    id x = dict();
    put(x, "name", rel);
    put(x, "size", MSG(id, id)(at, sel("objectForKey:"), string("NSFileSize")));
    id when = MSG(id, id)(at, sel("objectForKey:"), string("NSFileModificationDate"));
    put(x, "at", count((long long)(MSG(double)(when, sel("timeIntervalSince1970")) * 1000)));
    MSG(void, id)(list, sel("addObject:"), x);
  }
  id newest = MSG(id, id, bool)(class("NSSortDescriptor"), sel("sortDescriptorWithKey:ascending:"), string("at"), false);
  MSG(void, id)(list, sel("sortUsingDescriptors:"), MSG(id, id)(class("NSArray"), sel("arrayWithObject:"), newest));
  id d = dict();
  put(d, "ok", yes(true));
  put(d, "entries", list);
  answer(ident, d);
}
