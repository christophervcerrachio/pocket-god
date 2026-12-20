package app.pocketgod;

import android.content.Context;
import android.content.Intent;
import android.content.UriPermission;
import android.os.StatFs;
import android.util.Base64;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.Charset;
import java.nio.charset.CodingErrorAction;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/*
 * This phone's files, for agents on the computer, as on an iPhone (ios/app.c, "The phone's files"), 0.0.20:
 * PocketGod's own folder alone, kept in the app's own storage (files/PocketGod) and shown to the user as a place called
 * PocketGod in Android's Files app and file picker (Folder.java). Agents read all of it and write only in its
 * Downloads and (0.0.30) its Apps, the apps PocketGod houses (Apps.java). The page asks {files: {id, op, ...}}; the answer goes back to it as pgFiles(id, answer). Paths are
 * "<folder>/<path in it>": "Downloads/..." or "PocketGod/..."; PocketGod's own listing leaves out its Downloads,
 * listed on its own.
 *
 *   grants           {downloads: {where}, folder: {where}}: where the user finds them
 *   list {path}      [{name, dir, size}]: "" gives the two folders
 *   read {path, max} {kind: "text", text} or {kind: "binary", size, type}
 *   write {path, text}  only under Downloads
 *   put {path, data, part, parts, size}
 *                    one part of a file of any kind, its bytes in base64 (0.0.24), only under Downloads: the parts
 *                    come in order, each added to the end of ".<name>.part" beside it (the first starts it afresh);
 *                    after the last the whole is checked against its size and put in its place (putPart)
 *
 * And, for the shell built into PocketGod (0.0.25, the page's src/shell.js), on the same two folders, by the same rules:
 *
 *   stat {path}      {dir, size, mtime}; list's entries carry mtime too (ms since 1970)
 *   get {path, at, max}  bytes of a file of any kind, from at (4 MB a time at most), in base64: {data, size, at, count}
 *   mkdir {path}     a folder in Downloads, and the folders it goes in
 *   write {path, text, append}, put {..., append}  added to the end of the file there (the shell's >>)
 *   move, copy {from, to}  to a path in Downloads (moved only from Downloads); a file there replaced, never a folder
 *   trash {path}     from Downloads to PocketGod's Trash (PocketGod > Trash), never deleted
 *
 * The phone itself (where it is, its senses, a web request, a notification, something opened) is Phone.java's.
 *
 * A path is put together from its parts, none of them "." or "..", and must still be inside its folder once its links
 * are followed (canonical paths); a file is written beside itself and then put in its place, so a link there is
 * replaced, never followed. Lists, reads and writes are done off the screen's own thread, one at a time. Before
 * 0.0.20 agents could also read folders picked in Android's folder picker (kept as files.read, each with Android's
 * permission to read it) and wrote in Download/PocketGod: those permissions are given back and the setting removed,
 * once.
 */
final class Files {
  static final String DOWNLOADS = "Downloads";
  static final String APPS = "Apps";                // (0.0.30: the apps PocketGod houses, Apps.java; written too)
  static final String FOLDER = "PocketGod";
  static final Charset UTF8 = Charset.forName("UTF-8");

  final PocketGod app;
  final ExecutorService work = Executors.newSingleThreadExecutor();

  Files(PocketGod app) {
    this.app = app;
    forgetOld();
  }

  void close() {
    work.shutdownNow();
  }

  /* PocketGod's own folder (files/PocketGod in the app's storage), with its Downloads, made when missing. */
  static File folder(Context c) {
    File top = new File(c.getFilesDir(), FOLDER);
    new File(top, DOWNLOADS).mkdirs();
    new File(top, APPS).mkdirs();
    return top;
  }

  /* The folders let in before 0.0.20: Android's permissions for them given back, and the setting removed. */
  void forgetOld() {
    if (!app.settings.contains("files.read")) return;
    for (UriPermission p : app.getContentResolver().getPersistedUriPermissions()) {
      try {
        app.getContentResolver().releasePersistableUriPermission(p.getUri(), Intent.FLAG_GRANT_READ_URI_PERMISSION);
      } catch (Exception e) {
        /* (Android had let it go already) */
      }
    }
    app.settings.edit().remove("files.read").apply();
  }

  static void put(JSONObject o, String key, Object value) {
    try {
      o.put(key, value);
    } catch (JSONException e) {
      /* (a key and a value always go in) */
    }
  }

  static JSONObject answer(boolean ok) {
    JSONObject o = new JSONObject();
    put(o, "ok", ok);
    return o;
  }

  static JSONObject refused(String why) {
    JSONObject o = answer(false);
    put(o, "text", why);
    return o;
  }

  static JSONObject entry(String name, boolean dir, long size) {
    JSONObject e = new JSONObject();
    put(e, "name", name);
    put(e, "dir", dir);
    put(e, "size", size);
    return e;
  }

  static JSONObject entry(File f) {
    JSONObject e = entry(f.getName(), f.isDirectory(), f.isDirectory() ? 0 : f.length());
    put(e, "mtime", f.lastModified());                     // (0.0.25: for the shell's ls -l, find -mtime)
    return e;
  }

  static JSONObject where(String words) {
    JSONObject w = new JSONObject();
    put(w, "where", words);
    return w;
  }

  /* One of the page's requests (on the screen's thread). */
  void ask(JSONObject a) {
    final String id = a.optString("id", "");
    final String op = a.optString("op", "");
    if (id.isEmpty()) return;
    if ("grants".equals(op)) {
      JSONObject o = answer(true);
      put(o, "downloads", where(FOLDER + " › " + DOWNLOADS));
      put(o, "folder", where("Its own place in Android's Files app"));
      StatFs room = new StatFs(app.getFilesDir().getAbsolutePath());   // (0.0.25: the room on the phone, for df)
      put(o, "free", room.getAvailableBytes());
      put(o, "total", room.getTotalBytes());
      app.answer(id, o);
      return;
    }
    if ("applook".equals(op)) {                            // (0.0.30: a picture of a running app, Apps.java)
      if (app.apps != null) app.apps.look(id, a);
      return;
    }
    if (Phone.OPS.contains(op)) {                          // (0.0.25: the phone itself)
      app.phone.ask(id, op, a);
      return;
    }
    final JSONObject asked = a;
    work.execute(new Runnable() {
      public void run() {
        JSONObject o;
        try {
          if ("move".equals(op) || "copy".equals(op)) o = twoPaths("move".equals(op), asked.optString("from", ""), asked.optString("to", ""));
          else if ("trash".equals(op)) o = trash(asked.optString("path", ""));
          else o = onPath(op, asked.optString("path", ""), asked);
        } catch (Exception e) {
          o = refused("It didn't work here: " + e.getMessage());
        }
        app.answer(id, o);
      }
    });
  }

  /* A path's file inside its folder ("Downloads/..." or "PocketGod/..."), with its parts and whether it is in
     Downloads; or why not (write asks for Downloads). */
  static final class Place {
    final File file;
    final List<String> parts;
    final boolean downloads;
    final String why;

    Place(File file, List<String> parts, boolean downloads, String why) {
      this.file = file;
      this.parts = parts;
      this.downloads = downloads;
      this.why = why;
    }
  }

  static Place place(Context c, String path, boolean write) throws IOException {
    return place(folder(c), path, write);
  }

  /* (The same, in PocketGod's folder top: as the checks run it on a computer.) */
  static Place place(File top, String path, boolean write) throws IOException {
    List<String> parts = parts(path);
    if (parts.isEmpty()) return new Place(null, parts, false, "Name a file in Downloads, Apps or PocketGod.");
    String first = parts.get(0);
    boolean apps = APPS.equals(first);
    boolean writable = apps || DOWNLOADS.equals(first);
    if (!writable && !FOLDER.equals(first)) return new Place(null, parts, false, "No such folder here: agents see Downloads, Apps and PocketGod on this phone.");
    if (write && !writable) return new Place(null, parts, false, "Refused: agents may write only in Downloads and Apps on this phone.");
    File f = inside(apps ? new File(top, APPS) : writable ? new File(top, DOWNLOADS) : top, parts);
    if (f == null) return new Place(null, parts, writable, "Refused: that path leads outside its folder.");
    return new Place(f, parts, writable, null);
  }

  /* (0.0.25) move and copy: a file or a folder to a path in Downloads (moved only from Downloads; copied from
     PocketGod's folder too), replacing a file there, never a folder; never into itself. */
  JSONObject twoPaths(boolean move, String from, String to) throws IOException {
    Place a = place(app, from, move), b = place(app, to, true);
    if (a.file == null) return refused(a.why);
    if (b.file == null) return refused(b.why);
    if (a.parts.size() < 2) return refused("Name a file or a folder in it, not the folder itself.");
    if (b.parts.size() < 2) return refused("Name where it goes, in Downloads or Apps.");
    if (!a.file.exists()) return refused("No such file or folder.");
    File parent = b.file.getParentFile();
    if (parent == null || !parent.isDirectory()) return refused("The folder it goes in isn't there.");
    if (b.file.isDirectory()) return refused("A folder has that name there: it was left as it is.");
    String x = a.file.getCanonicalPath(), y = new File(parent.getCanonicalPath(), b.file.getName()).getPath();
    if (y.equals(x) || y.startsWith(x + File.separator)) return refused("It can't go into itself.");
    if (b.file.exists()) b.file.delete();
    boolean ok = move ? a.file.renameTo(b.file) : copyAll(a.file, b.file);
    if (!ok) return refused(move ? "It couldn't be moved." : "It couldn't be copied.");
    Folder.changed(app, Folder.idOf(app, parent));
    if (move && a.file.getParentFile() != null) Folder.changed(app, Folder.idOf(app, a.file.getParentFile()));
    JSONObject o = answer(true);
    put(o, "text", (move ? "Moved on the phone: " : "Copied on the phone: ") + join(b.parts));
    return o;
  }

  static String join(List<String> parts) {
    StringBuilder b = new StringBuilder();
    for (String p : parts) b.append(b.length() > 0 ? "/" : "").append(p);
    return b.toString();
  }

  /* A file copied, or a folder with all it holds. */
  static boolean copyAll(File from, File to) throws IOException {
    if (from.isDirectory()) {
      if (!to.mkdirs() && !to.isDirectory()) return false;
      File[] items = from.listFiles();
      if (items == null) return false;
      for (File x : items) if (!copyAll(x, new File(to, x.getName()))) return false;
      return true;
    }
    FileInputStream in = new FileInputStream(from);
    FileOutputStream out = new FileOutputStream(to);
    try {
      byte[] b = new byte[1 << 16];
      for (int n; (n = in.read(b)) > 0; ) out.write(b, 0, n);
    } finally {
      in.close();
      out.close();
    }
    return true;
  }

  /* (0.0.25) A file or a folder in Downloads moved to PocketGod's Trash (its own folder: Trash, a number added to a
     name taken), never deleted. */
  JSONObject trash(String path) throws IOException {
    Place a = place(app, path, true);
    if (a.file == null) return refused(a.why);
    if (a.parts.size() < 2) return refused("That folder stays where it is.");
    if (!a.file.exists()) return refused("No such file or folder.");
    File bin = new File(folder(app), "Trash");
    if (!bin.isDirectory() && !bin.mkdirs()) return refused("It couldn't be moved to the Trash.");
    String name = a.file.getName();
    int dot = name.lastIndexOf('.');
    String stem = dot > 0 ? name.substring(0, dot) : name, ext = dot > 0 ? name.substring(dot) : "";
    File to = new File(bin, name);
    for (int n = 2; to.exists() && n < 1000; n++) to = new File(bin, stem + " " + n + ext);
    File parent = a.file.getParentFile();
    if (!a.file.renameTo(to)) return refused("It couldn't be moved to the Trash.");
    if (parent != null) Folder.changed(app, Folder.idOf(app, parent));
    Folder.changed(app, Folder.idOf(app, bin));
    JSONObject o = answer(true);
    put(o, "text", "Moved to PocketGod › Trash: " + to.getName());
    return o;
  }

  /* A path's parts, none empty ("\" taken for "/"). */
  static List<String> parts(String path) {
    List<String> out = new ArrayList<String>();
    for (String p : path.replace('\\', '/').split("/")) if (!p.isEmpty()) out.add(p);
    return out;
  }

  /* The file a path names inside root (parts from the second on; none "." or ".."), or null if it would lead outside:
     the nearest part of it that exists, its links followed, must be root or inside it. */
  static File inside(File root, List<String> parts) throws IOException {
    File f = root;
    for (int i = 1; i < parts.size(); i++) {
      String p = parts.get(i);
      if (p.equals(".") || p.equals("..")) return null;
      f = new File(f, p);
    }
    File near = f;
    while (near != null && !near.exists()) near = near.getParentFile();
    if (near == null) return null;
    String r = root.getCanonicalPath(), n = near.getCanonicalPath();
    if (!n.equals(r) && !n.startsWith(r + File.separator)) return null;
    return f;
  }

  /* list, read and write, on one path (off the screen's thread). */
  JSONObject onPath(String op, String path, JSONObject asked) throws IOException {
    List<String> parts = parts(path);
    if (parts.isEmpty() && "stat".equals(op)) {
      JSONObject o = answer(true);
      put(o, "dir", true);
      put(o, "size", 0);
      put(o, "mtime", 0);
      return o;
    }
    if (parts.isEmpty()) {
      if (!"list".equals(op)) return refused("Name a file in Downloads, Apps or PocketGod.");
      JSONArray two = new JSONArray();
      two.put(entry(DOWNLOADS, true, 0));
      two.put(entry(APPS, true, 0));
      two.put(entry(FOLDER, true, 0));
      JSONObject o = answer(true);
      put(o, "entries", two);
      return o;
    }
    String first = parts.get(0);
    boolean apps = APPS.equals(first);
    boolean writable = apps || DOWNLOADS.equals(first);
    if (!writable && !FOLDER.equals(first)) return refused("No such folder here: agents see Downloads, Apps and PocketGod on this phone.");
    if (("write".equals(op) || "put".equals(op) || "mkdir".equals(op)) && !writable) return refused("Refused: agents may write only in Downloads and Apps on this phone.");
    File top = folder(app);
    File root = apps ? new File(top, APPS) : writable ? new File(top, DOWNLOADS) : top;
    File f = inside(root, parts);
    if (f == null) return refused("Refused: that path leads outside its folder.");
    if ("list".equals(op)) {
      File[] items = f.listFiles();
      if (items == null) return refused("It couldn't be listed (not a folder, or not there).");
      Arrays.sort(items);
      boolean atTop = parts.size() == 1;
      JSONArray out = new JSONArray();
      for (int i = 0; i < items.length && out.length() < 5000; i++) {
        File x = items[i];
        if (x.getName().startsWith(".")) continue;
        if (!writable && atTop && (DOWNLOADS.equals(x.getName()) || APPS.equals(x.getName()))) continue;      // (listed on their own)
        out.put(entry(x));
      }
      JSONObject o = answer(true);
      put(o, "entries", out);
      return o;
    }
    if ("stat".equals(op)) {                                // (0.0.25)
      if (!f.exists()) return refused("No such file or folder.");
      JSONObject o = answer(true);
      put(o, "dir", f.isDirectory());
      put(o, "size", f.isDirectory() ? 0 : f.length());
      put(o, "mtime", f.lastModified());
      return o;
    }
    if ("read".equals(op)) {
      if (!f.isFile()) return refused("No such file.");
      return read(new FileInputStream(f), f.length(), asked.optLong("max", 200000), f.getName());
    }
    if ("get".equals(op)) {                                 // (0.0.25: bytes of a file of any kind, for the shell)
      if (!f.exists()) return refused("No such file.");
      if (f.isDirectory()) return refused("A folder, not a file.");
      long size = f.length(), at = Math.max(0, Math.min(asked.optLong("at", 0), size));
      long max = asked.optLong("max", 2 * 1024 * 1024);
      if (max < 0 || max > 4 * 1024 * 1024) max = 4 * 1024 * 1024;
      byte[] b = new byte[(int) Math.min(max, size - at)];
      FileInputStream in = new FileInputStream(f);
      try {
        long skipped = 0;
        while (skipped < at) {
          long k = in.skip(at - skipped);
          if (k <= 0) break;
          skipped += k;
        }
        int got = 0;
        while (got < b.length) {
          int k = in.read(b, got, b.length - got);
          if (k <= 0) break;
          got += k;
        }
        if (got < b.length) b = Arrays.copyOf(b, got);
      } finally {
        in.close();
      }
      JSONObject o = answer(true);
      put(o, "data", Base64.encodeToString(b, Base64.NO_WRAP));
      put(o, "size", size);
      put(o, "at", at);
      put(o, "count", b.length);
      return o;
    }
    if ("mkdir".equals(op)) {                               // (0.0.25: a folder in Downloads, and those it goes in)
      if (parts.size() < 2) {
        JSONObject o = answer(true);
        put(o, "text", "Downloads is there.");
        return o;
      }
      File near = f;
      while (near != null && !near.exists()) near = near.getParentFile();
      if (near != null && !near.isDirectory()) return refused("A file has that name there.");
      if (!f.isDirectory() && !f.mkdirs()) return refused("It couldn't be made.");
      if (f.getParentFile() != null) Folder.changed(app, Folder.idOf(app, f.getParentFile()));
      JSONObject o = answer(true);
      put(o, "text", "Made on the phone: " + path);
      return o;
    }
    if ("write".equals(op)) {
      if (parts.size() < 2) return refused("Name a file in Downloads.");
      if (f.isDirectory()) return refused("A folder has that name there: it was left as it is.");
      File parent = f.getParentFile();
      if (parent == null || (!parent.isDirectory() && !parent.mkdirs())) return refused("It couldn't be written.");
      if (inside(root, parts) == null) return refused("Refused: that path leads outside its folder.");
      File writing = new File(parent, "." + f.getName() + ".writing");
      boolean append = asked.optBoolean("append", false) && f.isFile();    // (0.0.25: the shell's >>)
      if (append) copyAll(f, writing);
      FileOutputStream out = new FileOutputStream(writing, append);
      try {
        out.write(asked.optString("text", "").getBytes(UTF8));
      } finally {
        out.close();
      }
      if (!writing.renameTo(f)) {
        writing.delete();
        return refused("It couldn't be written.");
      }
      Folder.changed(app, Folder.idOf(app, parent));
      JSONObject o = answer(true);
      put(o, "text", "Written on the phone: " + path);
      return o;
    }
    if ("put".equals(op)) {
      if (parts.size() < 2) return refused("Name a file in Downloads.");
      if (f.isDirectory()) return refused("A folder has that name there: it was left as it is.");
      File parent = f.getParentFile();
      if (parent == null || (!parent.isDirectory() && !parent.mkdirs())) return refused("It couldn't be written.");
      if (inside(root, parts) == null) return refused("Refused: that path leads outside its folder.");
      byte[] bytes;
      try {
        bytes = Base64.decode(asked.optString("data", ""), Base64.DEFAULT);
      } catch (IllegalArgumentException e) {
        return refused("That part didn't come whole (not base64).");
      }
      int part = asked.optInt("part", 0), count = Math.max(1, asked.optInt("parts", 1));
      if (part <= 0 && asked.optBoolean("append", false) && f.isFile()) {   // (0.0.25: the shell's >>, from a copy)
        if (!copyAll(f, new File(parent, "." + f.getName() + ".part"))) return refused("It couldn't be added to.");
        part = -1;
      }
      Put p = putPart(f, path, bytes, part, count, asked.optLong("size", -1));
      if (p.ok && part + 1 >= count) Folder.changed(app, Folder.idOf(app, parent));
      JSONObject o = answer(p.ok);
      put(o, "text", p.text);
      return o;
    }
    return refused("Not something this phone does.");
  }

  /* What putting one part of a file did: whether it went, and what to say. */
  static final class Put {
    final boolean ok;
    final String text;

    Put(boolean ok, String text) {
      this.ok = ok;
      this.text = text;
    }
  }

  /* One part (0, 1, ... of parts) of a file sent from the computer, its bytes: added to the end of ".<name>.part"
     beside f (the first part starts it afresh; part -1, the first added to a copy of the file there: the shell's >>);
     after the last, the whole is checked against size (when it is known) and put in f's place, replacing any file
     there. Anything gone wrong takes the partial file away. */
  static Put putPart(File f, String path, byte[] bytes, int part, int parts, long size) throws IOException {
    File partial = new File(f.getParentFile(), "." + f.getName() + ".part");
    if (part != 0 && !partial.isFile()) return new Put(false, "It couldn't be written.");
    boolean adding = part != 0;                            // (part -1: the first, added to a copy of the file there)
    if (part < 0) part = 0;
    FileOutputStream out = null;
    boolean ok = false;
    try {
      out = new FileOutputStream(partial, adding);
      out.write(bytes);
      ok = true;
    } catch (IOException e) {
      ok = false;
    } finally {
      if (out != null) {
        try {
          out.close();
        } catch (IOException e) {
          ok = false;
        }
      }
    }
    if (!ok) {
      partial.delete();
      return new Put(false, "It couldn't be written.");
    }
    if (part + 1 < parts) return new Put(true, "Part " + (part + 1) + " of " + parts + " on the phone.");
    long got = partial.length();
    if (size >= 0 && got != size) {
      partial.delete();
      return new Put(false, "It came short on the phone and was let go: send it again.");
    }
    if (f.isDirectory()) {
      partial.delete();
      return new Put(false, "A folder has that name there: it was left as it is.");
    }
    if (f.exists()) f.delete();
    if (!partial.renameTo(f)) {
      partial.delete();
      return new Put(false, "It couldn't be put in its place.");
    }
    return new Put(true, "Written on the phone: " + path + " (" + got + " bytes)");
  }

  /* -- Reading ------------------------------------------------------------------------------------------------------- */

  /* At most max bytes of a file: as text if it is UTF-8 text (cut at a whole character), else what it is. */
  static JSONObject read(InputStream in, long size, long max, String name) throws IOException {
    if (in == null) return refused("It couldn't be read.");
    if (max <= 0) max = 200000;
    ByteArrayOutputStream kept = new ByteArrayOutputStream();
    byte[] b = new byte[65536];
    long total = 0;
    boolean more = false;
    try {
      for (int n; (n = in.read(b)) > 0; ) {
        int keep = (int) Math.max(0, Math.min(n, max - total));
        kept.write(b, 0, keep);
        total += n;
        if (total > max) {
          more = true;
          break;
        }
      }
    } finally {
      in.close();
    }
    byte[] data = kept.toByteArray();
    JSONObject o = answer(true);
    put(o, "size", size > 0 ? size : total);
    boolean text = true;
    for (int i = 0; i < data.length && i < 8000; i++) {
      if (data[i] == 0) {
        text = false;
        break;
      }
    }
    int end = data.length;
    if (more) {
      int i = end - 1, back = 0;
      while (i >= 0 && back < 3 && (data[i] & 0xC0) == 0x80) {
        i--;
        back++;
      }
      if (i >= 0) {
        int lead = data[i] & 0xFF;
        int length = lead >= 0xF0 ? 4 : lead >= 0xE0 ? 3 : lead >= 0xC0 ? 2 : 1;
        if (i + length > end) end = i;
      }
    }
    String words = null;
    if (text) {
      try {
        words = UTF8.newDecoder().onMalformedInput(CodingErrorAction.REPORT).onUnmappableCharacter(CodingErrorAction.REPORT)
            .decode(ByteBuffer.wrap(data, 0, end)).toString();
      } catch (CharacterCodingException e) {
        words = null;
      }
    }
    if (words != null) {
      put(o, "kind", "text");
      put(o, "text", more ? words + "\n(... the rest left out)" : words);
    } else {
      put(o, "kind", "binary");
      int dot = name.lastIndexOf('.');
      put(o, "type", dot < 0 ? "" : name.substring(dot + 1));
    }
    return o;
  }
}
