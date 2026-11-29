package app.omniplayr.companion;

import android.content.Intent;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "OmniPlayrWebView")
public class OmniPlayrWebViewPlugin extends Plugin {
    @PluginMethod
    public void open(PluginCall call) {
        String[] keys = {"serverName", "frontendUrl", "backendUrl", "accessToken", "refreshToken", "accessTokenExpires", "refreshTokenExpires"};
        Intent intent = new Intent(getActivity(), OmniPlayrActivity.class);
        for (String key : keys) {
            String value = call.getString(key);
            if (value == null || value.isEmpty()) {
                call.reject("Missing server connection information: " + key);
                return;
            }
            intent.putExtra(key, value);
        }
        getActivity().runOnUiThread(() -> {
            try {
                getActivity().startActivity(intent);
                call.resolve();
            } catch (Exception error) {
                call.reject("Unable to open OmniPlayr.");
            }
        });
    }
}
