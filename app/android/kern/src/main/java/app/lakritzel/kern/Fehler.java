package app.lakritzel.kern;

/** Ein Fehler mit einer Meldung, die so in der App stehen darf. */
public final class Fehler extends Exception {
    /**
     * `netz`: gerade keine Verbindung. `zugang`: Token abgelehnt. `fehlt`: gibt es nicht. `belegt`: gibt es schon.
     * `ungueltig`: Eingabe passt nicht. `sonst`: alles andere.
     */
    public final String art;

    public Fehler(String art, String meldung) {
        super(meldung);
        this.art = art;
    }

    public Fehler(String art, String meldung, Throwable ursache) {
        super(meldung, ursache);
        this.art = art;
    }
}
