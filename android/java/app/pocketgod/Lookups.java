package app.pocketgod;

import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.net.ConnectivityManager;
import android.net.LinkProperties;
import android.net.Network;
import android.net.VpnService;
import android.os.ParcelFileDescriptor;

import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/*
 * (0.0.36) Which app on the phone looks up which name: a VPN that stays on the phone. Android sends every app's name
 * lookups to the VPN's own DNS server, 10.111.222.2, the one address it routes (nothing else goes through it: no
 * other traffic, and none of PocketGod's own); each lookup is read here with the app that made it (Android says whose
 * socket it is: ConnectivityManager.getConnectionOwnerUid), passed on to the network's own DNS server as it was, and
 * its answer handed back, with the addresses it gave kept beside the name. Lookups an app makes itself, encrypted
 * (DNS over HTTPS, or Private DNS set to a provider in Android's settings), go straight there and are not seen.
 *
 * Android asks the user once to let PocketGod set up a VPN (Phone.traffic: VpnService.prepare), and runs one VPN at a
 * time: Phone.traffic waits while another one (Tailscale, say) is on, rather than turning it off. It runs from the
 * first traffic ask until 10 minutes after the last (Phone.trafficIdle), or until Android turns it off (onRevoke).
 *
 * The packets are read and written whole here (IPv4, UDP): Lookups.query, Lookups.reply and Lookups.addresses are
 * plain Java, run on the computer by the checks (check_0_0_36.py).
 */
public class Lookups extends VpnService {
  static final String HERE = "10.111.222.1", DNS = "10.111.222.2";
  static final int MOST = 500;
  static volatile Lookups running;
  static volatile long since;
  static volatile String why = "";
  static final LinkedHashMap<String, Flow> FLOWS = new LinkedHashMap<String, Flow>();

  static final class Flow {
    String app = "", id = "", host = "";
    int uid = -1, count;
    long first, last;
    final LinkedHashSet<String> addresses = new LinkedHashSet<String>();
  }

  /* A lookup as it came in: who sent it (address and port) and the name it asks for. */
  static final class Query {
    byte[] from = new byte[4], to = new byte[4];
    int fromPort, toPort, dnsAt, dnsLength, type;
    String name = "";
  }

  ParcelFileDescriptor tun;
  FileOutputStream out;
  Thread reader;
  final ExecutorService ask = Executors.newFixedThreadPool(4);
  final Map<Integer, String[]> apps = new HashMap<Integer, String[]>();

  @Override
  public int onStartCommand(Intent intent, int flags, int startId) {
    if (tun != null) return START_NOT_STICKY;
    try {
      Builder b = new Builder();
      b.setSession("PocketGod: which app looks up which name");
      b.addAddress(HERE, 32);
      b.addDnsServer(DNS);
      b.addRoute(DNS, 32);
      b.setBlocking(true);
      try { b.addDisallowedApplication(getPackageName()); } catch (PackageManager.NameNotFoundException e) { /* (ours) */ }
      try { Builder.class.getMethod("setMetered", boolean.class).invoke(b, false); } catch (Exception e) { /* (Android 10's own; the jar built against is older) */ }
      tun = b.establish();
    } catch (Exception e) {
      tun = null;
      why = "Android didn't start PocketGod's VPN: " + e.getMessage();
    }
    if (tun == null) {
      if (why.isEmpty()) why = "Android didn't start PocketGod's VPN (not allowed yet?).";
      stopSelf();
      return START_NOT_STICKY;
    }
    why = "";
    since = System.currentTimeMillis();
    out = new FileOutputStream(tun.getFileDescriptor());
    final FileInputStream in = new FileInputStream(tun.getFileDescriptor());
    reader = new Thread(new Runnable() {
      public void run() { read(in); }
    }, "PocketGod lookups");
    reader.start();
    running = this;
    return START_NOT_STICKY;
  }

  void read(FileInputStream in) {
    byte[] pkt = new byte[32767];
    while (tun != null) {
      int n;
      try { n = in.read(pkt); } catch (Exception e) { break; }
      if (n <= 0) continue;
      final Query q = query(pkt, n);
      if (q == null) continue;
      final byte[] dns = new byte[q.dnsLength];
      System.arraycopy(pkt, q.dnsAt, dns, 0, q.dnsLength);
      final int uid = owner(q);
      ask.execute(new Runnable() {
        public void run() { pass(q, dns, uid); }
      });
    }
  }

  /* Whose lookup it is: the app owning the socket (Android 10 and newer, for a VPN's own traffic), or -1. */
  int owner(Query q) {
    try {
      ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
      Object uid = ConnectivityManager.class.getMethod("getConnectionOwnerUid", int.class, InetSocketAddress.class, InetSocketAddress.class)
          .invoke(cm, 17 /* UDP */, new InetSocketAddress(InetAddress.getByAddress(q.from), q.fromPort),
              new InetSocketAddress(InetAddress.getByAddress(q.to), q.toPort));       // (Android 10's own: called by name)
      return uid instanceof Integer ? (Integer) uid : -1;
    } catch (Exception e) {
      return -1;
    }
  }

  String[] appOf(int uid) {
    synchronized (apps) {
      String[] known = apps.get(uid);
      if (known != null) return known;
      String[] got = {"Unknown", ""};
      PackageManager pm = getPackageManager();
      String[] pkgs = uid >= 0 ? pm.getPackagesForUid(uid) : null;
      if (uid == 1000) got = new String[] {"Android", "android"};
      else if (pkgs != null && pkgs.length > 0) {
        got = new String[] {pkgs[0], pkgs[0]};
        try {
          ApplicationInfo ai = pm.getApplicationInfo(pkgs[0], 0);
          CharSequence label = pm.getApplicationLabel(ai);
          if (label != null && label.length() > 0) got[0] = label.toString();
        } catch (Exception e) { /* its package name, then */ }
      }
      apps.put(uid, got);
      return got;
    }
  }

  /* The lookup passed on to the network's own DNS server, its answer back to the app; both noted. */
  void pass(Query q, byte[] dns, int uid) {
    String[] app = appOf(uid);
    note(app, uid, q.name, null);
    byte[] answer = null;
    DatagramSocket s = null;
    try {
      ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
      Network net = cm.getActiveNetwork();
      LinkProperties lp = net == null ? null : cm.getLinkProperties(net);
      List<InetAddress> servers = lp == null ? new ArrayList<InetAddress>() : lp.getDnsServers();
      if (servers.isEmpty()) throw new Exception("no DNS server on the network");
      s = new DatagramSocket();
      protect(s);
      if (net != null) net.bindSocket(s);
      s.setSoTimeout(5000);
      s.send(new DatagramPacket(dns, dns.length, servers.get(0), 53));
      byte[] got = new byte[4096];
      DatagramPacket p = new DatagramPacket(got, got.length);
      s.receive(p);
      answer = new byte[p.getLength()];
      System.arraycopy(got, 0, answer, 0, p.getLength());
    } catch (Exception e) {
      answer = failed(dns);
    } finally {
      if (s != null) s.close();
    }
    if (answer == null) return;
    note(app, uid, q.name, addresses(answer, answer.length));
    byte[] back = reply(q, answer, answer.length);
    try {
      synchronized (this) { if (out != null) out.write(back); }
    } catch (Exception e) { /* the VPN is going */ }
  }

  static Flow note(String[] app, int uid, String host, List<String> got) {
    if (host == null || host.isEmpty()) return null;
    synchronized (FLOWS) {
      String key = uid + "|" + host;
      Flow f = FLOWS.get(key);
      long now = System.currentTimeMillis();
      if (f == null) {
        if (FLOWS.size() >= MOST) FLOWS.remove(FLOWS.keySet().iterator().next());
        f = new Flow();
        f.app = app[0];
        f.id = app[1];
        f.uid = uid;
        f.host = host;
        f.first = now;
        FLOWS.put(key, f);
      }
      if (got == null) { f.count++; f.last = now; }
      else for (String a : got) if (f.addresses.size() < 8) f.addresses.add(a);
      return f;
    }
  }

  static void stopNow() {
    Lookups l = running;
    if (l != null) l.end();
  }

  void end() {
    running = null;
    ParcelFileDescriptor t = tun;
    tun = null;
    synchronized (this) { out = null; }
    try { if (t != null) t.close(); } catch (Exception e) { /* gone */ }
    ask.shutdownNow();
    stopSelf();
  }

  @Override
  public void onRevoke() {
    why = "Android turned PocketGod's VPN off (another VPN, or you, in its settings).";
    end();
  }

  @Override
  public void onDestroy() {
    if (running == this) end();
    super.onDestroy();
  }

  // -- the packets, whole: plain Java (the checks run them on the computer) ------------------------------------------

  /* A lookup in an IPv4 packet: UDP to the VPN's DNS server, port 53, with one question; null for anything else. */
  static Query query(byte[] p, int n) {
    if (n < 28 || (p[0] >> 4 & 15) != 4 || p[9] != 17) return null;
    int ihl = (p[0] & 15) * 4;
    if (n < ihl + 8 + 12) return null;
    Query q = new Query();
    System.arraycopy(p, 12, q.from, 0, 4);
    System.arraycopy(p, 16, q.to, 0, 4);
    q.fromPort = (p[ihl] & 255) << 8 | (p[ihl + 1] & 255);
    q.toPort = (p[ihl + 2] & 255) << 8 | (p[ihl + 3] & 255);
    if (q.toPort != 53) return null;
    int udpLength = (p[ihl + 4] & 255) << 8 | (p[ihl + 5] & 255);
    q.dnsAt = ihl + 8;
    q.dnsLength = Math.min(n - q.dnsAt, udpLength - 8);
    if (q.dnsLength < 12) return null;
    int questions = (p[q.dnsAt + 4] & 255) << 8 | (p[q.dnsAt + 5] & 255);
    if (questions < 1) return null;
    int[] at = {q.dnsAt + 12};
    q.name = name(p, q.dnsAt, q.dnsAt + q.dnsLength, at);
    if (q.name == null) return null;
    if (at[0] + 2 <= q.dnsAt + q.dnsLength) q.type = (p[at[0]] & 255) << 8 | (p[at[0] + 1] & 255);
    return q;
  }

  /* A name in a DNS message (start: the message's first byte; at[0]: where the name is, moved past it), with its
     pointers followed; null when it runs off the message. */
  static String name(byte[] m, int start, int end, int[] at) {
    StringBuilder s = new StringBuilder();
    int i = at[0], jumps = 0;
    boolean jumped = false;
    while (true) {
      if (i >= end) return null;
      int len = m[i] & 255;
      if (len == 0) { i++; break; }
      if ((len & 0xc0) == 0xc0) {
        if (i + 1 >= end || ++jumps > 16) return null;
        int to = start + ((len & 0x3f) << 8 | (m[i + 1] & 255));
        if (!jumped) at[0] = i + 2;
        jumped = true;
        i = to;
        continue;
      }
      if (i + 1 + len > end) return null;
      if (s.length() > 0) s.append('.');
      for (int k = 0; k < len; k++) {
        char c = (char) (m[i + 1 + k] & 255);
        s.append(c >= 'A' && c <= 'Z' ? (char) (c + 32) : c);
      }
      i += 1 + len;
    }
    if (!jumped) at[0] = i;
    return s.toString();
  }

  /* The addresses an answer gives (its A and AAAA records), as text. */
  static List<String> addresses(byte[] m, int n) {
    List<String> out = new ArrayList<String>();
    if (n < 12) return out;
    int qd = (m[4] & 255) << 8 | (m[5] & 255), an = (m[6] & 255) << 8 | (m[7] & 255);
    int[] at = {12};
    for (int i = 0; i < qd; i++) {
      if (name(m, 0, n, at) == null) return out;
      at[0] += 4;
    }
    for (int i = 0; i < an && at[0] < n; i++) {
      if (name(m, 0, n, at) == null || at[0] + 10 > n) return out;
      int type = (m[at[0]] & 255) << 8 | (m[at[0] + 1] & 255);
      int len = (m[at[0] + 8] & 255) << 8 | (m[at[0] + 9] & 255);
      int data = at[0] + 10;
      if (data + len > n) return out;
      try {
        if (type == 1 && len == 4) out.add(InetAddress.getByAddress(java.util.Arrays.copyOfRange(m, data, data + 4)).getHostAddress());
        if (type == 28 && len == 16) out.add(InetAddress.getByAddress(java.util.Arrays.copyOfRange(m, data, data + 16)).getHostAddress());
      } catch (Exception e) { /* (not an address) */ }
      at[0] = data + len;
    }
    return out;
  }

  /* The answer as a packet back to the app: IPv4 and UDP, from the VPN's DNS server's port 53 to where it came from. */
  static byte[] reply(Query q, byte[] dns, int n) {
    byte[] p = new byte[28 + n];
    p[0] = 0x45;
    int total = p.length;
    p[2] = (byte) (total >> 8);
    p[3] = (byte) total;
    p[6] = 0x40;                                         // (don't fragment)
    p[8] = 64;                                           // (time to live)
    p[9] = 17;                                           // (UDP)
    System.arraycopy(q.to, 0, p, 12, 4);
    System.arraycopy(q.from, 0, p, 16, 4);
    int sum = 0;
    for (int i = 0; i < 20; i += 2) sum += (p[i] & 255) << 8 | (p[i + 1] & 255);
    while ((sum >> 16) != 0) sum = (sum & 0xffff) + (sum >> 16);
    sum = ~sum & 0xffff;
    p[10] = (byte) (sum >> 8);
    p[11] = (byte) sum;
    p[20] = (byte) (q.toPort >> 8);
    p[21] = (byte) q.toPort;
    p[22] = (byte) (q.fromPort >> 8);
    p[23] = (byte) q.fromPort;
    p[24] = (byte) ((8 + n) >> 8);
    p[25] = (byte) (8 + n);                              // (its checksum left 0: none, as IPv4 allows)
    System.arraycopy(dns, 0, p, 28, n);
    return p;
  }

  /* An answer saying the lookup failed (SERVFAIL), for one the network's server didn't answer: the app tries again. */
  static byte[] failed(byte[] dns) {
    if (dns.length < 12) return null;
    byte[] a = dns.clone();
    a[2] = (byte) (0x80 | (dns[2] & 0x79));               // (an answer, its question's opcode and wish for recursion)
    a[3] = (byte) 0x82;                                   // (recursion available; SERVFAIL)
    return a;
  }

  /* What is known now, for Phone.traffic: the newest first. */
  static List<Flow> snapshot() {
    List<Flow> out = new ArrayList<Flow>();
    synchronized (FLOWS) { out.addAll(FLOWS.values()); }
    java.util.Collections.sort(out, new java.util.Comparator<Flow>() {
      public int compare(Flow a, Flow b) { return Long.compare(b.last, a.last); }
    });
    return out;
  }

  static Intent consent(Context c) {
    return VpnService.prepare(c);
  }
}
