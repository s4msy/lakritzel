package app.lakritzel.kern;

import java.io.EOFException;
import java.io.InterruptedIOException;
import java.net.SocketException;
import java.net.URI;
import java.net.URISyntaxException;
import java.net.UnknownHostException;
import java.util.Locale;
import javax.net.ssl.SSLException;
import javax.net.ssl.SSLHandshakeException;
import org.eclipse.jgit.errors.NoRemoteRepositoryException;
import org.eclipse.jgit.transport.CredentialItem;
import org.eclipse.jgit.transport.CredentialsProvider;
import org.eclipse.jgit.transport.URIish;

/** Adresse, Anmeldung und verständliche Meldungen, wenn die Verbindung zum Git-Server scheitert. */
final class Netz {
    private Netz() {}

    /** Bringt die eingegebene Adresse in Form. Das Token darf nur verschlüsselt auf die Reise. */
    static String adresse(String eingabe, boolean auchHttp) throws Fehler {
        String s = eingabe == null ? "" : eingabe.strip();
        if (s.startsWith("git@") || s.startsWith("ssh:")) {
            throw new Fehler("ungueltig", "Bitte die HTTPS-Adresse nehmen, nicht die für SSH.");
        }
        if (!s.contains("://")) s = "https://" + s;
        URI u;
        try {
            u = new URI(s);
        } catch (URISyntaxException e) {
            throw new Fehler("ungueltig", "Diese Adresse ist unvollständig oder enthält ungültige Zeichen.");
        }
        if (u.getUserInfo() != null) throw new Fehler("ungueltig", "Zugangsdaten gehören nicht in die Adresse, sondern in das Feld für das Token.");
        boolean http = "http".equalsIgnoreCase(u.getScheme());
        if (http && !auchHttp) throw new Fehler("ungueltig", "Die Adresse muss mit https:// beginnen, sonst wäre dein Token unterwegs mitzulesen.");
        if (!http && !"https".equalsIgnoreCase(u.getScheme())) throw new Fehler("ungueltig", "Die Adresse muss mit https:// beginnen.");
        String pfad = u.getPath() == null ? "" : u.getPath().replaceAll("/+$", "");
        if (u.getHost() == null || pfad.isEmpty()) throw new Fehler("ungueltig", "In der Adresse fehlt das Repo, zum Beispiel https://git.example.org/anna/notizen.git");
        return u.getScheme().toLowerCase(Locale.ROOT) + "://" + u.getRawAuthority() + u.getRawPath().replaceAll("/+$", "");
    }

    /** Gibt das Token nur an den Server heraus, für den es gedacht ist, auch wenn der woandershin weiterleitet. */
    static CredentialsProvider anmeldung(String url, String token) {
        URI ziel = URI.create(url);
        return new CredentialsProvider() {
            @Override
            public boolean isInteractive() {
                return false;
            }

            @Override
            public boolean supports(CredentialItem... was) {
                for (CredentialItem i : was) {
                    if (!(i instanceof CredentialItem.Username || i instanceof CredentialItem.Password)) return false;
                }
                return true;
            }

            @Override
            public boolean get(URIish wohin, CredentialItem... was) {
                boolean derselbe = ziel.getHost().equalsIgnoreCase(wohin.getHost()) && ziel.getScheme().equalsIgnoreCase(wohin.getScheme()) && ziel.getPort() == wohin.getPort();
                if (!derselbe || !supports(was)) return false;
                for (CredentialItem i : was) {
                    // Forgejo und GitHub erkennen die Person am Token. Der Name darf nur nicht leer sein.
                    if (i instanceof CredentialItem.Username n) n.setValue("git");
                    else if (i instanceof CredentialItem.Password p) p.setValue(token.toCharArray());
                }
                return true;
            }
        };
    }

    static Fehler deute(Exception e, boolean beimSenden) {
        if (e instanceof Fehler f) return f;
        String text = "";
        for (Throwable t = e; t != null; t = t.getCause() == t ? null : t.getCause()) {
            if (t instanceof SSLHandshakeException) return new Fehler("sonst", "Die Verbindung ist nicht vertrauenswürdig: Android kennt das Zertifikat dieses Servers nicht.", e);
            if (t instanceof UnknownHostException || t instanceof SocketException || t instanceof InterruptedIOException || t instanceof EOFException || t instanceof SSLException) {
                return new Fehler("netz", "Der Git-Server ist nicht erreichbar.", e);
            }
            if (t instanceof NoRemoteRepositoryException) return new Fehler("fehlt", "Unter dieser Adresse gibt es kein Repo, oder das Token darf es nicht sehen.", e);
            text += " " + t.getMessage();
        }
        String klein = text.toLowerCase(Locale.ROOT);
        if (klein.contains("not authorized") || klein.contains("authentication not supported") || klein.contains("authentication is required") || klein.contains(" 401")) {
            return new Fehler("zugang", "Der Git-Server nimmt das Token nicht an. Vielleicht ist es abgelaufen.", e);
        }
        if (klein.contains("not permitted") || klein.contains("forbidden") || klein.contains(" 403")) {
            return new Fehler("zugang", beimSenden ? "Das Token darf in dieses Repo nicht schreiben." : "Das Token darf dieses Repo nicht lesen.", e);
        }
        // Hinter vielen Adressen antwortet ein Proxy, während der Git-Server neu startet.
        if (klein.matches("(?s).* 50[234]\\b.*")) return new Fehler("netz", "Der Git-Server antwortet gerade nicht.", e);
        String kurz = String.valueOf(e.getMessage());
        return new Fehler("sonst", kurz.length() > 300 ? kurz.substring(0, 300) : kurz, e);
    }
}
