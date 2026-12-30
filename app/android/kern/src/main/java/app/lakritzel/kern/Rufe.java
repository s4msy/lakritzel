package app.lakritzel.kern;

import java.util.ArrayList;
import java.util.Base64;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Consumer;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Was die Oberfläche von der Ablage verlangen kann (app/src/lib/bruecke.ts). Das Token kommt nur herein, nie heraus. */
public final class Rufe {
    private final Ablage ablage;
    private final Eingang eingang;
    private final Server server;
    private final Ordnerstand ordner;

    public Rufe(Ablage ablage, Eingang eingang, Server server, Ordnerstand ordner) {
        this.ablage = ablage;
        this.eingang = eingang;
        this.server = server;
        this.ordner = ordner;
    }

    private static String text(JSONObject d, String name) {
        return d.isNull(name) ? null : d.optString(name);
    }

    private static List<String> liste(JSONObject d, String name) throws JSONException {
        List<String> aus = new ArrayList<>();
        JSONArray a = d.optJSONArray(name);
        for (int i = 0; a != null && i < a.length(); i++) aus.add(a.getString(i));
        return aus;
    }

    private static Object oderNull(Object wert) {
        return wert == null ? JSONObject.NULL : wert;
    }

    private static JSONObject fassung(Ablage.Fassung f) throws JSONException {
        return new JSONObject().put("pfad", f.pfad()).put("inhalt", f.inhalt()).put("hash", f.hash());
    }

    private static JSONObject stand(Ablage.Zusammengefuehrt z) throws JSONException {
        JSONArray konflikte = new JSONArray();
        for (Ablage.Konflikt k : z.konflikte()) {
            konflikte.put(new JSONObject()
                    .put("pfad", k.pfad())
                    .put("text", k.text())
                    .put("basis", oderNull(k.basis()))
                    .put("eigen", oderNull(k.eigen()))
                    .put("fremd", oderNull(k.fremd())));
        }
        return new JSONObject().put("kopf", z.kopf()).put("fremd", z.fremd()).put("konflikte", konflikte).put("kopien", new JSONArray(z.kopien()));
    }

    private static JSONArray historie(java.util.List<Historie.Eintrag> log) throws JSONException {
        JSONArray alle = new JSONArray();
        for (Historie.Eintrag e : log) {
            JSONArray schritte = new JSONArray();
            for (Historie.Schritt s : e.schritte()) {
                JSONObject o = new JSONObject().put("art", s.art()).put("pfad", s.pfad()).put("blob", s.blob()).put("blobDavor", s.blobDavor());
                if (s.vorher() != null) o.put("vorher", s.vorher());
                schritte.put(o);
            }
            alle.put(new JSONObject().put("commit", e.commit()).put("eltern", e.eltern()).put("zeit", e.zeit()).put("name", e.name())
                    .put("email", e.email()).put("betreff", e.betreff()).put("schritte", schritte));
        }
        return alle;
    }

    public JSONObject ausfuehren(String methode, JSONObject d, Consumer<String> fortschritt) throws Exception {
        JSONObject aus = new JSONObject();
        switch (methode) {
            case "stand" -> {
                aus.put("eingerichtet", ablage.eingerichtet());
                if (ablage.eingerichtet()) aus.put("adresse", ablage.adresse()).put("kopf", ablage.kopf()).put("server", oderNull(server.adresse()));
            }
            case "einrichten" -> ablage.einrichten(text(d, "adresse"), text(d, "token"), fortschritt);
            case "trennen" -> {
                ablage.trennen();
                eingang.leeren();
                server.trennen();
                ordner.leeren();
            }
            case "serverVerbinden" -> server.verbinden(text(d, "code"));
            case "serverTrennen" -> server.trennen();
            case "server" -> aus = server.json(text(d, "methode"), text(d, "pfad"), d.isNull("daten") ? null : d.get("daten").toString());
            case "geteilt" -> aus.put("sendungen", eingang.liste());
            case "erledigt" -> eingang.erledigt(liste(d, "ids"));
            case "ordner" -> aus.put("zu", oderNull(ordner.lesen()));
            case "ordnerMerken" -> ordner.merken(d.getJSONArray("zu"));
            case "ungesendet" -> aus.put("ungesendet", ablage.ungesendet());
            case "verzeichnis" -> aus.put("hashes", new JSONObject(ablage.verzeichnis()));
            case "lesen" -> aus = fassung(ablage.lesen(text(d, "pfad")));
            case "mehrereLesen" -> {
                JSONArray alle = new JSONArray();
                for (Ablage.Fassung f : ablage.mehrereLesen(liste(d, "pfade"))) alle.put(fassung(f));
                aus.put("notizen", alle);
            }
            case "schreiben" -> {
                Ablage.Geschrieben g = ablage.schreiben(text(d, "pfad"), d.getString("inhalt"), text(d, "erwartet"));
                aus.put("hash", g.hash()).put("da", g.da() == null ? JSONObject.NULL : fassung(g.da()));
            }
            case "verschmelzen" -> aus.put("text", oderNull(Ablage.verschmelzen(d.getString("da"), d.getString("basis"), d.getString("neu"))));
            case "kopie" -> aus.put("pfad", ablage.kopie(text(d, "pfad"), d.getString("inhalt")));
            case "bild" -> aus.put("pfad", ablage.bild(text(d, "pfad"), Base64.getDecoder().decode(d.getString("daten"))));
            case "umbenennen" -> ablage.umbenennen(text(d, "pfad"), text(d, "nach"));
            case "loeschen" -> ablage.loeschen(text(d, "pfad"), liste(d, "bilder"));
            case "festhalten" -> ablage.festhalten(text(d, "betreff"));
            case "historie" -> {
                java.util.List<Historie.Eintrag> log = ablage.historie(text(d, "bekannt"));
                aus.put("kopf", ablage.kopf()).put("log", log == null ? JSONObject.NULL : historie(log));
            }
            case "alteNotiz" -> aus.put("inhalt", new String(ablage.alteDatei(text(d, "commit"), text(d, "pfad")), java.nio.charset.StandardCharsets.UTF_8));
            case "alteDateien" -> aus.put("pfade", new JSONArray(ablage.alteDateien(text(d, "commit"), text(d, "ordner"))));
            case "altesBild" -> aus.put("pfad", ablage.bild(text(d, "pfad"), ablage.alteDatei(text(d, "commit"), text(d, "pfad"))));
            case "holen" -> aus = stand(ablage.holen());
            case "zusammenfuehren" -> {
                Map<String, Ablage.Loesung> loesungen = new HashMap<>();
                JSONArray a = d.getJSONArray("loesungen");
                for (int i = 0; i < a.length(); i++) {
                    JSONObject l = a.getJSONObject(i);
                    loesungen.put(l.getString("pfad"), new Ablage.Loesung(text(l, "inhalt"), l.optBoolean("eigen"), l.optBoolean("kopie")));
                }
                aus = stand(ablage.zusammenfuehren(text(d, "kopf"), text(d, "fremd"), loesungen));
            }
            case "senden" -> aus.put("angenommen", ablage.senden());
            default -> throw new Fehler("ungueltig", "Unbekannter Aufruf: " + methode);
        }
        return aus;
    }
}
