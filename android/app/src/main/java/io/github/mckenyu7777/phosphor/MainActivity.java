package io.github.mckenyu7777.phosphor;

import android.os.Bundle;
import android.os.SystemClock;
import android.webkit.WebView;

import androidx.core.splashscreen.SplashScreen;

import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;

public class MainActivity extends BridgeActivity {
    private boolean introShown = false;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Android's own launch screen (plain black here) stays until the page's intro is drawn, so nothing blank shows
        // between the two; never longer than four seconds
        SplashScreen launch = SplashScreen.installSplashScreen(this);
        long until = SystemClock.uptimeMillis() + 4000;
        launch.setKeepOnScreenCondition(() -> !introShown && SystemClock.uptimeMillis() < until);
        launch.setOnExitAnimationListener((view) -> view.remove());
        // plugins that live in the app itself (not in an npm package) are registered by hand
        registerPlugin(MediaControlsPlugin.class);
        registerPlugin(AppUpdaterPlugin.class);
        registerPlugin(DeviceMusicPlugin.class);
        super.onCreate(savedInstanceState);
        if (getBridge() != null) {
            getBridge().addWebViewListener(new WebViewListener() {
                @Override
                public void onPageCommitVisible(WebView view, String url) {
                    introShown = true;
                }
            });
        } else {
            introShown = true;
        }
    }
}
