package app.lakritzel;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void load() {
        registerPlugin(KernPlugin.class);
        super.load();
        bridge.setWebViewClient(new Dateien(bridge));
    }
}
