package app.pocketgod;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.ContentValues;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.webkit.MimeTypeMap;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.Charset;
import java.nio.charset.CodingErrorAction;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/*
 * This phone's files, for an agent on the computer, as on an iPhone (ios/app.c, "The phone's files"). The page asks
 * {files: {id, op, ...}}; the answer goes back to it as pgFiles(id, answer). Paths are "<folder>/<path in it>":
 *
 *   - each folder the user let agents read, picked in Android's own folder picker (kept, by its name, with the read
 *     permission Android gives for it), read only; and
 *   - "Downloads": Download/PocketGod on the phone, the one place an agent may write. Android lets an app write there
 *     with no permission asked (and read back what it wrote there); nothing else is ever written.
 *
 *   grants           {read: [{name}], write: {name}, auto: true}
 *   grant {kind}     the folder picker, for a folder to read ("read"); "write" needs nothing (it is always there)
 *   forget {name}    a folder no longer read
 *   list {path}      [{name, dir, size}]: "" gives the folders themselves
 *   read {path, max} {kind: "text", text} or {kind: "binary", size, type}
 *   write {path, text}  only under Downloads
 *
 * A folder picked is read through Android's document tree for it, which holds only what is inside it; in Downloads a
 * path is put together from its parts, none of them "." or "..". Lists, reads and writes are done off the screen's own
 * thread, one at a time.
 */
final class Files {
  static final int PICK = 8;
  static final String DOWNLOADS = "Downloads";
  static final String WHERE = "Download/PocketGod/";
  static final Uri SHARED = Uri.parse("content://media/external/downloads");
  static final String DIR = DocumentsContract.Document.MIME_TYPE_DIR;
  static final Charset UTF8 = Charset.forName("UTF-8");

  final PocketGod app;
  final ExecutorService work = Executors.newSingleThreadExecutor();
  /* The request a picker is open for. */
  String pending;

  Files(PocketGod app) {
    this.app = app;
  }

  void close() {
    work.shutdownNow();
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

  /* The folders kept: [{name, uri}]. */
  JSONArray kept() {
    try {
      return new JSONArray(app.settings.getString("files.read", "[]"));
    } catch (JSONException e) {
      return new JSONArray();
    }
  }

  void keep(JSONArray all) {
    app.settings.edit().putString("files.read", all.toString()).apply();
  }

  JSONObject keptNamed(String name) {
    JSONArray all = kept();
    for (int i = 0; i < all.length(); i++) {
      JSONObject k = all.optJSONObject(i);
      if (k != null && name.equals(k.optString("name"))) return k;
    }
    return null;
  }

  /* One of the page's requests (on the screen's thread). */
  void ask(JSONObject a) {
    final String id = a.optString("id", "");
    final String op = a.optString("op", "");
    if (id.isEmpty()) return;
    if ("grants".equals(op)) {
      JSONObject o = answer(true);
      JSONArray read = new JSONArray();
      JSONArray all = kept();
      for (int i = 0; i < all.length(); i++) {
        JSONObject e = new JSONObject();
        put(e, "name", all.optJSONObject(i) == null ? "?" : all.optJSONObject(i).optString("name"));
        read.put(e);
      }
      put(o, "read", read);
      JSONObject w = new JSONObject();
      put(w, "name", "Download/PocketGod");
      put(o, "write", w);
      put(o, "auto", true);
      app.answer(id, o);
      return;
    }
    if ("grant".equals(op)) {
      if ("write".equals(a.optString("kind"))) {
        JSONObject o = answer(true);
        put(o, "name", "Download/PocketGod");
        app.answer(id, o);
        return;
      }
      if (pending != null) app.answer(pending, refused("Another folder was asked for."));
      pending = id;
      try {
        app.startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE), PICK);
      } catch (ActivityNotFoundException e) {
        pending = null;
        app.answer(id, refused("This phone has no folder picker."));
      }
      return;
    }
    if ("forget".equals(op)) {
      String name = a.optString("name");
      JSONArray all = kept();
      for (int i = all.length() - 1; i >= 0; i--) {
        JSONObject k = all.optJSONObject(i);
        if (k == null || !name.equals(k.optString("name"))) continue;
        try {
          app.getContentResolver().releasePersistableUriPermission(Uri.parse(k.optString("uri")), Intent.FLAG_GRANT_READ_URI_PERMISSION);
        } catch (Exception e) {
          /* (Android had let it go already) */
        }
        all.remove(i);
      }
      keep(all);
      app.answer(id, answer(true));
      return;
    }
    final JSONObject asked = a;
    work.execute(new Runnable() {
      public void run() {
        JSONObject o;
        try {
          o = onPath(op, asked.optString("path", ""), asked);
        } catch (Exception e) {
          o = refused("It didn't work here: " + e.getMessage());
        }
        app.answer(id, o);
      }
    });
  }

  /* The folder the user picked: kept, with Android's permission to read it, under a name of its own. */
  void picked(int result, Intent data) {
    String id = pending;
    pending = null;
    if (id == null) return;
    Uri tree = data == null ? null : data.getData();
    if (result != Activity.RESULT_OK || tree == null) {
      app.answer(id, refused(""));
      return;
    }
    try {
      app.getContentResolver().takePersistableUriPermission(tree, Intent.FLAG_GRANT_READ_URI_PERMISSION);
    } catch (Exception e) {
      app.answer(id, refused("That folder can't be kept."));
      return;
    }
    String name = nameOf(tree);
    String unique = name;
    for (int n = 2; DOWNLOADS.equals(unique) || keptNamed(unique) != null; n++) unique = name + " " + n;
    JSONObject k = new JSONObject();
    put(k, "name", unique);
    put(k, "uri", tree.toString());
    JSONArray all = kept();
    all.put(k);
    keep(all);
    JSONObject o = answer(true);
    put(o, "name", unique);
    app.answer(id, o);
  }

  /* A picked folder's own name. */
  String nameOf(Uri tree) {
    String doc = DocumentsContract.getTreeDocumentId(tree);
    Cursor c = null;
    try {
      c = app.getContentResolver().query(DocumentsContract.buildDocumentUriUsingTree(tree, doc),
          new String[] {DocumentsContract.Document.COLUMN_DISPLAY_NAME}, null, null, null);
      if (c != null && c.moveToFirst() && c.getString(0) != null) return c.getString(0);
    } catch (Exception e) {
      /* (named from its id below) */
    } finally {
      if (c != null) c.close();
    }
    String tail = doc.substring(doc.lastIndexOf(':') + 1);
    tail = tail.substring(tail.lastIndexOf('/') + 1);
    return tail.isEmpty() ? "Folder" : tail;
  }

  /* list, read and write, on one path. */
  JSONObject onPath(String op, String path, JSONObject asked) throws Exception {
    List<String> parts = new ArrayList<String>();
    for (String p : path.replace('\\', '/').split("/")) {
      if (p.isEmpty()) continue;
      if (".".equals(p) || "..".equals(p)) return refused("Refused: that path leads outside its folder.");
      parts.add(p);
    }
    if (parts.isEmpty()) return "list".equals(op) ? roots() : refused("Name a file in one of the folders.");
    String first = parts.remove(0);
    if (DOWNLOADS.equals(first)) return downloads(op, parts, asked);
    JSONObject k = keptNamed(first);
    if (k == null) return refused("No such folder here: the user hasn't let agents read it.");
    if ("write".equals(op)) return refused("Refused: agents may write only in Downloads on this phone.");
    return tree(op, Uri.parse(k.getString("uri")), parts, asked);
  }

  JSONObject roots() {
    JSONArray out = new JSONArray();
    JSONArray all = kept();
    for (int i = 0; i < all.length(); i++) {
      JSONObject k = all.optJSONObject(i);
      if (k != null) out.put(entry(k.optString("name"), true, 0));
    }
    out.put(entry(DOWNLOADS, true, 0));
    JSONObject o = answer(true);
    put(o, "entries", out);
    return o;
  }

  /* -- A folder the user picked ------------------------------------------------------------------------------------- */

  static final String[] COLUMNS = {
      DocumentsContract.Document.COLUMN_DOCUMENT_ID, DocumentsContract.Document.COLUMN_DISPLAY_NAME,
      DocumentsContract.Document.COLUMN_MIME_TYPE, DocumentsContract.Document.COLUMN_SIZE};

  JSONObject tree(String op, Uri tree, List<String> parts, JSONObject asked) throws Exception {
    ContentResolver resolver = app.getContentResolver();
    String doc = DocumentsContract.getTreeDocumentId(tree);
    String type = DIR;
    long size = 0;
    String name = "";
    for (String part : parts) {
      if (!DIR.equals(type)) return refused(name + " is a file, not a folder.");
      String[] found = null;
      Cursor c = resolver.query(DocumentsContract.buildChildDocumentsUriUsingTree(tree, doc), COLUMNS, null, null, null);
      try {
        while (c != null && c.moveToNext()) {
          if (part.equals(c.getString(1))) {
            found = new String[] {c.getString(0), c.getString(2), c.isNull(3) ? "0" : String.valueOf(c.getLong(3))};
            break;
          }
        }
      } finally {
        if (c != null) c.close();
      }
      if (found == null) return refused("Nothing called " + part + " there.");
      doc = found[0];
      type = found[1];
      size = Long.parseLong(found[2]);
      name = part;
    }
    if ("list".equals(op)) {
      if (!DIR.equals(type)) return refused(name + " is a file, not a folder: read it.");
      JSONArray out = new JSONArray();
      Cursor c = resolver.query(DocumentsContract.buildChildDocumentsUriUsingTree(tree, doc), COLUMNS, null, null, null);
      try {
        while (c != null && c.moveToNext() && out.length() < 500) {
          String n = c.getString(1);
          if (n == null || n.startsWith(".")) continue;
          out.put(entry(n, DIR.equals(c.getString(2)), c.isNull(3) ? 0 : c.getLong(3)));
        }
      } finally {
        if (c != null) c.close();
      }
      JSONObject o = answer(true);
      put(o, "entries", out);
      return o;
    }
    if ("read".equals(op)) {
      if (DIR.equals(type)) return refused(name + " is a folder: list it.");
      return read(resolver.openInputStream(DocumentsContract.buildDocumentUriUsingTree(tree, doc)), size, asked.optLong("max", 200000), name);
    }
    return refused("Not something this phone does.");
  }

  /* -- Downloads (Download/PocketGod) ------------------------------------------------------------------------------- */

  JSONObject downloads(String op, List<String> parts, JSONObject asked) throws Exception {
    ContentResolver resolver = app.getContentResolver();
    StringBuilder where = new StringBuilder(WHERE);
    if ("list".equals(op)) {
      for (String p : parts) where.append(p).append('/');
      String dir = where.toString();
      JSONArray out = new JSONArray();
      Set<String> folders = new LinkedHashSet<String>();
      Cursor c = resolver.query(SHARED, new String[] {"_display_name", "_size", "relative_path"}, "relative_path LIKE ?", new String[] {dir + "%"}, null);
      try {
        while (c != null && c.moveToNext() && out.length() < 500) {
          String at = c.getString(2);
          if (at == null) continue;
          if (!at.endsWith("/")) at = at + "/";
          if (at.equals(dir)) out.put(entry(c.getString(0), false, c.isNull(1) ? 0 : c.getLong(1)));
          else if (at.startsWith(dir)) folders.add(at.substring(dir.length(), at.indexOf('/', dir.length())));
        }
      } finally {
        if (c != null) c.close();
      }
      for (String f : folders) out.put(entry(f, true, 0));
      JSONObject o = answer(true);
      put(o, "entries", out);
      return o;
    }
    if (parts.isEmpty()) return refused("Name a file in Downloads.");
    String name = parts.get(parts.size() - 1);
    for (int i = 0; i < parts.size() - 1; i++) where.append(parts.get(i)).append('/');
    long[] found = find(resolver, where.toString(), name);
    if ("read".equals(op)) {
      if (found == null) return refused("No such file in Downloads.");
      return read(resolver.openInputStream(ContentUris.withAppendedId(SHARED, found[0])), found[1], asked.optLong("max", 200000), name);
    }
    if ("write".equals(op)) {
      byte[] text = asked.optString("text", "").getBytes(UTF8);
      Uri u;
      if (found != null) {
        u = ContentUris.withAppendedId(SHARED, found[0]);
        OutputStream out = resolver.openOutputStream(u, "wt");
        try {
          out.write(text);
        } finally {
          out.close();
        }
      } else {
        ContentValues v = new ContentValues();
        v.put("_display_name", name);
        v.put("mime_type", typeOf(name));
        v.put("relative_path", where.toString());
        v.put("is_pending", 1);
        u = resolver.insert(SHARED, v);
        if (u == null) return refused("It couldn't be written.");
        OutputStream out = resolver.openOutputStream(u, "w");
        try {
          out.write(text);
        } finally {
          out.close();
        }
        v.clear();
        v.put("is_pending", 0);
        resolver.update(u, v, null, null);
      }
      /* (Android may have named it differently: "notes (1).txt" when another app's notes.txt is there.) */
      String given = name;
      Cursor c = resolver.query(u, new String[] {"_display_name"}, null, null, null);
      try {
        if (c != null && c.moveToFirst() && c.getString(0) != null) given = c.getString(0);
      } finally {
        if (c != null) c.close();
      }
      JSONObject o = answer(true);
      put(o, "text", "Written on the phone: " + where + given);
      return o;
    }
    return refused("Not something this phone does.");
  }

  /* A file of this app's in Download/PocketGod: {its id, its size}, or nothing. */
  static long[] find(ContentResolver resolver, String where, String name) {
    Cursor c = resolver.query(SHARED, new String[] {"_id", "_size"}, "relative_path = ? AND _display_name = ?", new String[] {where, name}, null);
    try {
      if (c != null && c.moveToFirst()) return new long[] {c.getLong(0), c.isNull(1) ? 0 : c.getLong(1)};
    } finally {
      if (c != null) c.close();
    }
    return null;
  }

  static String typeOf(String name) {
    int dot = name.lastIndexOf('.');
    String type = dot < 0 ? null : MimeTypeMap.getSingleton().getMimeTypeFromExtension(name.substring(dot + 1).toLowerCase(Locale.ROOT));
    return type != null ? type : "application/octet-stream";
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
