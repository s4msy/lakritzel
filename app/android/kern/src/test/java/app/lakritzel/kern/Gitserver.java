package app.lakritzel.kern;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Base64;
import java.util.Map;
import java.util.concurrent.Executors;

/** Ein echter Git-Server: `git http-backend` hinter einer Anmeldung mit Token, so wie bei Forgejo und GitHub. */
final class Gitserver implements AutoCloseable {
    static final String TOKEN = "geheim-123";
    static final String NUR_LESEN = "nur-lesen-456";

    final Path wurzel;
    private final HttpServer server;
    /** Läuft einmal vor dem nächsten Hochladen, etwa um ein schnelleres Gerät zu spielen. */
    volatile Runnable vorEmpfang;

    Gitserver(Path wurzel) throws Exception {
        this.wurzel = Files.createDirectories(wurzel);
        git(wurzel, "init", "-q", "--bare", "-b", "main", "notizen.git");
        git(wurzel.resolve("notizen.git"), "config", "http.receivepack", "true");
        server = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
        server.setExecutor(Executors.newCachedThreadPool(r -> {
            Thread t = new Thread(r);
            t.setDaemon(true);
            return t;
        }));
        server.createContext("/", this::antworte);
        server.start();
    }

    String adresse() {
        return "http://127.0.0.1:" + server.getAddress().getPort() + "/notizen.git";
    }

    static String git(Path ort, String... args) throws Exception {
        String[] alle = new String[args.length + 5];
        System.arraycopy(new String[] {"git", "-c", "user.name=Anna", "-c", "user.email=anna@test"}, 0, alle, 0, 5);
        System.arraycopy(args, 0, alle, 5, args.length);
        Process p = new ProcessBuilder(alle).directory(ort.toFile()).redirectErrorStream(true).start();
        String aus = new String(p.getInputStream().readAllBytes(), StandardCharsets.UTF_8);
        if (p.waitFor() != 0) throw new IOException(String.join(" ", args) + ": " + aus);
        return aus.strip();
    }

    private void antworte(HttpExchange x) throws IOException {
        try (x) {
            byte[] koerper = x.getRequestBody().readAllBytes();
            String kopf = x.getRequestHeaders().getFirst("Authorization");
            String token = "";
            if (kopf != null && kopf.startsWith("Basic ")) token = new String(Base64.getDecoder().decode(kopf.substring(6)), StandardCharsets.UTF_8).replaceFirst("^[^:]*:", "");
            boolean schreibt = (x.getRequestURI() + "").contains("git-receive-pack");
            if (!token.equals(TOKEN) && !token.equals(NUR_LESEN)) {
                x.getResponseHeaders().add("WWW-Authenticate", "Basic realm=\"Test\"");
                x.sendResponseHeaders(401, -1);
                return;
            }
            if (schreibt && token.equals(NUR_LESEN)) {
                x.sendResponseHeaders(403, -1);
                return;
            }
            Runnable vorher = vorEmpfang;
            if (schreibt && x.getRequestMethod().equals("POST") && vorher != null) {
                vorEmpfang = null;
                vorher.run();
            }
            ProcessBuilder b = new ProcessBuilder("git", "http-backend");
            Map<String, String> e = b.environment();
            e.put("GIT_PROJECT_ROOT", wurzel.toString());
            e.put("GIT_HTTP_EXPORT_ALL", "1");
            e.put("REMOTE_USER", "anna");
            e.put("REQUEST_METHOD", x.getRequestMethod());
            e.put("PATH_INFO", x.getRequestURI().getPath());
            e.put("QUERY_STRING", x.getRequestURI().getRawQuery() == null ? "" : x.getRequestURI().getRawQuery());
            e.put("CONTENT_LENGTH", String.valueOf(koerper.length));
            for (String[] k : new String[][] {{"Content-Type", "CONTENT_TYPE"}, {"Content-Encoding", "HTTP_CONTENT_ENCODING"}, {"Git-Protocol", "GIT_PROTOCOL"}}) {
                String v = x.getRequestHeaders().getFirst(k[0]);
                if (v != null) e.put(k[1], v);
            }
            Process p = b.redirectError(ProcessBuilder.Redirect.DISCARD).start();
            try (var ein = p.getOutputStream()) {
                ein.write(koerper);
            }
            byte[] aus = p.getInputStream().readAllBytes();
            int ende = 0;
            while (!(aus[ende] == '\r' && aus[ende + 1] == '\n' && aus[ende + 2] == '\r')) ende++;
            int status = 200;
            for (String z : new String(aus, 0, ende, StandardCharsets.UTF_8).split("\r\n")) {
                String[] t = z.split(": ", 2);
                if (t[0].equals("Status")) status = Integer.parseInt(t[1].substring(0, 3));
                else x.getResponseHeaders().add(t[0], t[1]);
            }
            ByteArrayOutputStream rest = new ByteArrayOutputStream();
            rest.write(aus, ende + 4, aus.length - ende - 4);
            x.sendResponseHeaders(status, rest.size() == 0 ? -1 : rest.size());
            if (rest.size() > 0) rest.writeTo(x.getResponseBody());
        }
    }

    @Override
    public void close() {
        server.stop(0);
    }
}
