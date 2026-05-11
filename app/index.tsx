import notifee, {
  AndroidImportance,
  EventType,
  AuthorizationStatus as NotifeeAuthorizationStatus,
} from "@notifee/react-native";
import messaging, {
  FirebaseMessagingTypes,
} from "@react-native-firebase/messaging";
import * as SplashScreen from "expo-splash-screen";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  BackHandler,
  Linking,
  PermissionsAndroid,
  Platform,
  Share,
  StyleSheet,
  Text,
  ToastAndroid,
  View,
} from "react-native";
import { WebView } from "react-native-webview";
import type {
  ShouldStartLoadRequest,
  WebViewMessageEvent,
} from "react-native-webview/lib/WebViewTypes";

const WEBSITE_URL = "https://www.tastizo.com/";
const FCM_TOKEN_SAVE_URL = "https://tastizo.com/api/v1/fcm-tokens/save";
const FCM_TOKEN_REMOVE_BASE_URL =
  "https://tastizo.com/api/v1/fcm-tokens/remove";
const WEBVIEW_USER_AGENT =
  "Mozilla/5.0 (Linux; Android 14; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36";
const EXTERNAL_SCHEMES = [
  "upi:",
  "intent:",
  "phonepe:",
  "gpay:",
  "paytmmp:",
  "tez:",
  "credpay:",
  "bhim:",
  "whatsapp:",
  "tel:",
  "mailto:",
  "sms:",
];
const BACK_EXIT_TIMEOUT_MS = 2000;
const BACK_NAVIGATION_GUARD_MS = 350;
const NOTIFICATION_CHANNEL_ID = "default";
const NOTIFICATION_CHANNEL_NAME = "Default Notifications";
const NOTIFICATION_ACCENT_COLOR = "#16A34A";
const WEB_READY_SIGNAL = "WEB_READY";
const INJECTED_BRIDGE = `
  (function () {
    if (window.__TASTIZO_NATIVE_BRIDGE__) {
      true;
      return;
    }

    window.__TASTIZO_NATIVE_BRIDGE__ = true;

    function postMessage(type, payload) {
      if (!window.ReactNativeWebView || !window.ReactNativeWebView.postMessage) {
        return;
      }

      window.ReactNativeWebView.postMessage(JSON.stringify({
        type: type,
        payload: payload || {},
      }));
    }

    function postRawMessage(value) {
      if (!window.ReactNativeWebView || !window.ReactNativeWebView.postMessage) {
        return;
      }

      window.ReactNativeWebView.postMessage(String(value));
    }

    var lastPostedAuthToken = null;
    var hasPostedWebReady = false;

    function notifyWebReady() {
      if (hasPostedWebReady) {
        return;
      }

      hasPostedWebReady = true;
      postRawMessage('${WEB_READY_SIGNAL}');
    }

    function postAuthToken(token) {
      var normalizedToken = token ? String(token).trim() : '';
      if (!normalizedToken || normalizedToken === lastPostedAuthToken) {
        return;
      }

      lastPostedAuthToken = normalizedToken;
      postMessage('auth-token', { token: normalizedToken });
    }

    // Native Share Implementation
    var nativeShare = function (data) {
      postMessage('native-share', {
        title: data && data.title ? String(data.title) : '',
        text: data && data.text ? String(data.text) : '',
        url: data && data.url ? String(data.url) : window.location.href,
      });

      return Promise.resolve();
    };

    try {
      Object.defineProperty(navigator, 'share', {
        configurable: true,
        value: nativeShare,
      });
    } catch (error) {
      navigator.share = nativeShare;
    }

    try {
      Object.defineProperty(navigator, 'canShare', {
        configurable: true,
        value: function () {
          return true;
        },
      });
    } catch (error) {
      navigator.canShare = function () {
        return true;
      };
    }

    // Auth Token Sync Implementation
    function readCookieToken() {
      try {
        var cookieMatch = document.cookie.match(/(?:^|;\\s*)(token|accessToken|auth_token|userToken)=([^;]+)/i);
        if (cookieMatch && cookieMatch[2]) {
          return decodeURIComponent(cookieMatch[2]);
        }
      } catch (e) {}

      return '';
    }

    function syncAuthToken() {
      try {
        var token = localStorage.getItem('token') || 
                    localStorage.getItem('accessToken') || 
                    localStorage.getItem('auth_token') || 
                    localStorage.getItem('userToken') ||
                    sessionStorage.getItem('token') ||
                    sessionStorage.getItem('accessToken') ||
                    sessionStorage.getItem('auth_token') ||
                    sessionStorage.getItem('userToken') ||
                    readCookieToken();
        if (token) {
          postAuthToken(token);
        }
      } catch (e) {}
    }

    window.__TASTIZO_SYNC_AUTH_TOKEN__ = syncAuthToken;

    // Check on load
    syncAuthToken();

    if (document.readyState === 'complete') {
      setTimeout(notifyWebReady, 0);
    } else {
      window.addEventListener('load', function () {
        setTimeout(notifyWebReady, 0);
      }, { once: true });
    }

    // Register a service worker only when the website provides one.
    // This helps cache static assets without forcing stale API data.
    try {
      if (
        'serviceWorker' in navigator &&
        window.isSecureContext &&
        !window.__TASTIZO_SW_REGISTERED__
      ) {
        window.__TASTIZO_SW_REGISTERED__ = true;
        window.addEventListener('load', function () {
          navigator.serviceWorker.register('/sw.js').catch(function () {
            // Ignore missing service worker files or unsupported environments.
          });
        }, { once: true });
      }
    } catch (e) {}

    function isEditableElement(element) {
      if (!element || !element.tagName) {
        return false;
      }

      var tagName = String(element.tagName).toLowerCase();
      if (
        tagName === 'input' ||
        tagName === 'textarea' ||
        tagName === 'select'
      ) {
        return true;
      }

      return !!element.isContentEditable;
    }

    function shouldOffsetForKeyboard(occludedBottom) {
      if (occludedBottom <= 120) {
        return false;
      }

      try {
        return isEditableElement(document.activeElement);
      } catch (e) {
        return false;
      }
    }

    function findBottomFixedNavigation() {
      try {
        var elements = Array.prototype.slice.call(document.querySelectorAll('body *'));
        var bestMatch = null;
        var bestScore = -1;

        for (var i = 0; i < elements.length; i += 1) {
          var element = elements[i];
          if (!element || !element.getBoundingClientRect) {
            continue;
          }

          var rect = element.getBoundingClientRect();
          if (rect.height < 40 || rect.height > 160) {
            continue;
          }
          if (rect.width < window.innerWidth * 0.7) {
            continue;
          }
          if (rect.top < window.innerHeight * 0.7) {
            continue;
          }
          if (Math.abs(window.innerHeight - rect.bottom) > 24) {
            continue;
          }

          var computed = window.getComputedStyle(element);
          if (computed.position !== 'fixed') {
            continue;
          }
          if (computed.display === 'none' || computed.visibility === 'hidden') {
            continue;
          }

          var text = ((element.innerText || element.textContent || '') + '').toLowerCase();
          var labelScore = 0;
          if (text.indexOf('delivery') >= 0) labelScore += 2;
          if (text.indexOf('dining') >= 0) labelScore += 2;
          if (text.indexOf('profile') >= 0) labelScore += 2;
          if (text.indexOf('under') >= 0) labelScore += 1;

          var interactiveChildren = element.querySelectorAll('a, button, [role="button"]').length;
          if (interactiveChildren >= 3) {
            labelScore += 3;
          }

          var zIndex = parseInt(computed.zIndex || '0', 10);
          var score = labelScore * 10 + (isNaN(zIndex) ? 0 : zIndex);

          if (score > bestScore) {
            bestScore = score;
            bestMatch = element;
          }
        }

        return bestMatch;
      } catch (e) {
        return null;
      }
    }

    var lastBottomNavigation = null;
    var lastBottomNavigationBaseOffset = 0;

    function readBottomNavigationBaseOffset(element, computedStyle) {
      try {
        if (!element) {
          return 0;
        }

        var dataBottom = element.getAttribute('data-native-bottom-base');
        if (dataBottom !== null && dataBottom !== '') {
          var persistedBottom = parseFloat(String(dataBottom));
          return isNaN(persistedBottom) ? 0 : persistedBottom;
        }

        var computedBottom = computedStyle ? computedStyle.bottom : '';
        var baseBottom = computedBottom || '0';
        var parsedBottom = parseFloat(String(baseBottom).replace('px', ''));
        var normalizedBottom = isNaN(parsedBottom) ? 0 : parsedBottom;

        element.setAttribute('data-native-bottom-base', String(normalizedBottom));

        return normalizedBottom;
      } catch (e) {
        return 0;
      }
    }

    function syncBottomFixedNavigation() {
      try {
        var nav = findBottomFixedNavigation();
        if (!nav) {
          return;
        }

        var computed = window.getComputedStyle(nav);
        if (nav !== lastBottomNavigation) {
          lastBottomNavigation = nav;
          lastBottomNavigationBaseOffset = readBottomNavigationBaseOffset(nav, computed);
        }

        var visibleViewportBottom = window.visualViewport
          ? window.visualViewport.height + window.visualViewport.offsetTop
          : window.innerHeight;
        var occludedBottom = Math.max(0, Math.round(window.innerHeight - visibleViewportBottom));
        var shouldLiftForKeyboard = shouldOffsetForKeyboard(occludedBottom);
        var nextBottom = lastBottomNavigationBaseOffset + (shouldLiftForKeyboard ? occludedBottom : 0);

        nav.style.setProperty(
          'bottom',
          nextBottom + 'px',
          'important'
        );
      } catch (e) {}
    }

    var syncBottomFixedNavigationSoon = function () {
      setTimeout(syncBottomFixedNavigation, 50);
      setTimeout(syncBottomFixedNavigation, 250);
      setTimeout(syncBottomFixedNavigation, 800);
    };

    window.addEventListener('load', syncBottomFixedNavigationSoon);
    window.addEventListener('resize', syncBottomFixedNavigationSoon);
    window.addEventListener('orientationchange', syncBottomFixedNavigationSoon);

    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', syncBottomFixedNavigationSoon);
      window.visualViewport.addEventListener('scroll', syncBottomFixedNavigationSoon);
    }

    try {
      var bottomNavObserver = new MutationObserver(function () {
        syncBottomFixedNavigationSoon();
      });
      bottomNavObserver.observe(document.documentElement || document.body, {
        childList: true,
        subtree: true,
      });
    } catch (e) {}

    syncBottomFixedNavigationSoon();

    // Smooth scrolling and mobile-web tuning.
    try {
      var existingViewport = document.querySelector('meta[name="viewport"]');
      if (!existingViewport) {
        var viewport = document.createElement('meta');
        viewport.name = 'viewport';
        viewport.content = 'width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover';
        document.head.appendChild(viewport);
      }

      var style = document.createElement('style');
      style.innerHTML = [
        'html, body {',
        '  -webkit-overflow-scrolling: touch !important;',
        '  overscroll-behavior-y: contain;',
        '  scroll-behavior: smooth;',
        '  text-rendering: optimizeLegibility;',
        '  -webkit-font-smoothing: antialiased;',
        '}',
        'body {',
        '  transform: translateZ(0);',
        '  backface-visibility: hidden;',
        '}',
        '* {',
        '  -webkit-tap-highlight-color: rgba(0,0,0,0);',
        '}'
      ].join('');
      document.head.appendChild(style);
    } catch (e) {}

    // Listen for storage changes
    window.addEventListener('storage', function(e) {
      if (['token', 'accessToken', 'auth_token', 'userToken'].includes(e.key)) {
        syncAuthToken();
      }
    });

    window.addEventListener('pageshow', syncAuthToken);
    window.addEventListener('focus', syncAuthToken);
    window.addEventListener('hashchange', syncAuthToken);
    window.addEventListener('popstate', syncAuthToken);
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) {
        syncAuthToken();
      }
    });

    // Intercept localStorage.setItem
    var originalSetItem = localStorage.setItem;
    localStorage.setItem = function(key, value) {
      originalSetItem.apply(this, arguments);
      if (['token', 'accessToken', 'auth_token', 'userToken'].includes(key)) {
        syncAuthToken();
      }
    };

    var originalSessionSetItem = sessionStorage.setItem;
    sessionStorage.setItem = function(key, value) {
      originalSessionSetItem.apply(this, arguments);
      if (['token', 'accessToken', 'auth_token', 'userToken'].includes(key)) {
        syncAuthToken();
      }
    };

    // Intercept localStorage.removeItem for logout
    var originalRemoveItem = localStorage.removeItem;
    localStorage.removeItem = function(key) {
      originalRemoveItem.apply(this, arguments);
      if (['token', 'accessToken', 'auth_token', 'userToken'].includes(key)) {
        postMessage('logout', {});
      }
    };

    var originalSessionRemoveItem = sessionStorage.removeItem;
    sessionStorage.removeItem = function(key) {
      originalSessionRemoveItem.apply(this, arguments);
      if (['token', 'accessToken', 'auth_token', 'userToken'].includes(key)) {
        postMessage('logout', {});
      }
    };

    var originalFetch = window.fetch;
    if (originalFetch) {
      window.fetch = function(input, init) {
        try {
          var headers = init && init.headers;
          var authHeader = '';

          if (headers) {
            if (typeof headers.get === 'function') {
              authHeader = headers.get('Authorization') || headers.get('authorization') || '';
            } else if (Array.isArray(headers)) {
              for (var i = 0; i < headers.length; i += 1) {
                var pair = headers[i];
                if (pair && String(pair[0]).toLowerCase() === 'authorization') {
                  authHeader = pair[1];
                  break;
                }
              }
            } else {
              authHeader = headers.Authorization || headers.authorization || '';
            }
          }

          if (authHeader && /^Bearer\\s+/i.test(String(authHeader))) {
            postAuthToken(String(authHeader).replace(/^Bearer\\s+/i, ''));
          }
        } catch (e) {}

        return originalFetch.apply(this, arguments).then(function(response) {
          try {
            syncAuthToken();
          } catch (e) {}
          return response;
        });
      };
    }

    var originalXhrOpen = XMLHttpRequest.prototype.open;
    var originalXhrSetRequestHeader = XMLHttpRequest.prototype.setRequestHeader;
    XMLHttpRequest.prototype.open = function() {
      this.__tastizoAuthHeader = '';
      try {
        this.addEventListener('loadend', syncAuthToken);
      } catch (e) {}
      return originalXhrOpen.apply(this, arguments);
    };
    XMLHttpRequest.prototype.setRequestHeader = function(header, value) {
      try {
        if (String(header).toLowerCase() === 'authorization' && /^Bearer\\s+/i.test(String(value))) {
          this.__tastizoAuthHeader = value;
          postAuthToken(String(value).replace(/^Bearer\\s+/i, ''));
        }
      } catch (e) {}
      return originalXhrSetRequestHeader.apply(this, arguments);
    };

    true;
  })();
`;

type WebMessage = {
  type?: string;
  payload?: {
    text?: string;
    title?: string;
    url?: string;
    token?: string;
  };
};

type NavigationStateSnapshot = {
  canGoBack: boolean;
  url?: string;
};

async function ensureNotificationChannel(): Promise<string> {
  return notifee.createChannel({
    id: NOTIFICATION_CHANNEL_ID,
    name: NOTIFICATION_CHANNEL_NAME,
    importance: AndroidImportance.HIGH,
    sound: "default",
    vibration: true,
  });
}

async function displaySystemNotification(
  remoteMessage: FirebaseMessagingTypes.RemoteMessage,
) {
  const title = remoteMessage.notification?.title?.trim() || "Tastizo";
  const body = remoteMessage.notification?.body?.trim() || "";
  const channelId = await ensureNotificationChannel();

  await notifee.displayNotification({
    title,
    body,
    data: remoteMessage.data,
    android: {
      channelId,
      smallIcon: "ic_launcher",
      largeIcon: "ic_launcher",
      circularLargeIcon: true,
      color: NOTIFICATION_ACCENT_COLOR,
      pressAction: {
        id: "default",
      },
      importance: AndroidImportance.HIGH,
      sound: "default",
      vibrationPattern: [300, 500],
    },
  });
}

messaging().setBackgroundMessageHandler(async (remoteMessage) => {
  if (!remoteMessage.notification) {
    await displaySystemNotification(remoteMessage);
  }
});

function normalizeUrl(url: string): string {
  try {
    const parsed = new URL(url);
    const hostname = parsed.hostname.replace(/^www\./i, "").toLowerCase();
    const pathname = parsed.pathname.replace(/\/+$/, "") || "/";
    return `${parsed.protocol}//${hostname}${pathname}`;
  } catch {
    return url.replace(/\/+$/, "");
  }
}

function isRootUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    const hostname = parsed.hostname.replace(/^www\./i, "").toLowerCase();
    const pathname = parsed.pathname.replace(/\/+$/, "") || "/";
    return hostname === "tastizo.com" && pathname === "/";
  } catch {
    return false;
  }
}

function parseIntentFallbackUrl(url: string): string | null {
  const match = url.match(/S\.browser_fallback_url=([^;]+);/i);
  if (!match?.[1]) {
    return null;
  }

  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

function toAndroidIntentAppUrl(url: string): string | null {
  const packageMatch = url.match(/;package=([^;]+);/i);
  if (!packageMatch?.[1]) {
    return null;
  }

  const packageName = packageMatch[1];
  const schemeMatch = url.match(/scheme=([^;]+);/i);
  const scheme = schemeMatch?.[1];

  if (!scheme) {
    return `market://details?id=${packageName}`;
  }

  switch (packageName) {
    case "com.google.android.apps.nbu.paisa.user":
      return "tez://upi/pay";
    case "com.phonepe.app":
      return "phonepe://pay";
    case "net.one97.paytm":
      return "paytmmp://pay";
    default:
      return `${scheme}://`;
  }
}

export default function HomeScreen() {
  const webViewRef = useRef<WebView>(null);
  const hasHiddenSplashRef = useRef(false);
  const canGoBackRef = useRef(false);
  const currentUrlRef = useRef(WEBSITE_URL);
  const lastBackPressRef = useRef(0);
  const lastSavedFcmKeyRef = useRef("");
  const backNavigationLockRef = useRef(false);
  const backNavigationTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  const [sourceUrl, setSourceUrl] = useState(WEBSITE_URL);
  const [fcmToken, setFcmToken] = useState<string | null>(null);
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [canGoBack, setCanGoBack] = useState(false);
  const [isInitialWebReady, setIsInitialWebReady] = useState(false);

  const webViewSource = useMemo(
    () => ({
      uri: sourceUrl,
      headers: {
        "Accept-Language": "en-IN,en-US;q=0.9,en;q=0.8",
      },
    }),
    [sourceUrl],
  );

  const resolveNotificationTargetUrl = useCallback(
    (data?: Record<string, unknown>) => {
      const rawPath = data?.path ?? data?.route;
      if (typeof rawPath !== "string" || !rawPath) {
        return null;
      }

      return rawPath.startsWith("http")
        ? rawPath
        : `${WEBSITE_URL}${rawPath.startsWith("/") ? rawPath.slice(1) : rawPath}`;
    },
    [],
  );

  const releaseBackNavigationLock = useCallback(() => {
    if (backNavigationTimerRef.current) {
      clearTimeout(backNavigationTimerRef.current);
    }

    backNavigationTimerRef.current = setTimeout(() => {
      backNavigationLockRef.current = false;
    }, BACK_NAVIGATION_GUARD_MS);
  }, []);

  const syncNavigationState = useCallback(
    (navigationState: NavigationStateSnapshot) => {
      const nextUrl = navigationState.url || currentUrlRef.current;
      currentUrlRef.current = nextUrl;
      canGoBackRef.current = navigationState.canGoBack;
      setCanGoBack(navigationState.canGoBack);
    },
    [],
  );

  const navigateToUrl = useCallback(
    (url: string) => {
      const nextUrl = url.trim();
      if (!nextUrl) {
        return;
      }

      const targetUrl = normalizeUrl(nextUrl);
      const activeUrl = normalizeUrl(currentUrlRef.current);
      const sourceStateUrl = normalizeUrl(sourceUrl);

      currentUrlRef.current = nextUrl;
      if (
        activeUrl !== targetUrl &&
        sourceStateUrl === targetUrl &&
        webViewRef.current
      ) {
        webViewRef.current.injectJavaScript(
          `window.location.replace(${JSON.stringify(nextUrl)}); true;`,
        );
        return;
      }

      setSourceUrl((current) =>
        normalizeUrl(current) === targetUrl ? current : nextUrl,
      );
    },
    [sourceUrl],
  );

  // Request notification permissions and get FCM token
  useEffect(() => {
    const setupMessaging = async () => {
      try {
        await ensureNotificationChannel();
        const settings = await notifee.requestPermission();
        if (
          settings.authorizationStatus !==
            NotifeeAuthorizationStatus.AUTHORIZED &&
          settings.authorizationStatus !==
            NotifeeAuthorizationStatus.PROVISIONAL
        ) {
          console.log("Notification permission not granted.");
        }

        const authStatus = await messaging().requestPermission();
        const enabled =
          authStatus === messaging.AuthorizationStatus.AUTHORIZED ||
          authStatus === messaging.AuthorizationStatus.PROVISIONAL;

        if (enabled) {
          const token = await messaging().getToken();
          setFcmToken(token);
          console.log("--- YOUR FCM DEVICE TOKEN ---");
          console.log(token);
          console.log("-----------------------------");
        }
      } catch (error) {
        console.error("Messaging setup failed:", error);
      }
    };

    setupMessaging();

    // Listen for token refreshes
    return messaging().onTokenRefresh((token) => {
      setFcmToken(token);
    });
  }, []);

  // Handle incoming notifications (Background/Quit state)
  useEffect(() => {
    // When the app is opened from a quit state via a notification
    messaging()
      .getInitialNotification()
      .then((remoteMessage) => {
        const fullUrl = resolveNotificationTargetUrl(remoteMessage?.data);
        if (fullUrl) {
          navigateToUrl(fullUrl);
        }
      });

    notifee.getInitialNotification().then((initialNotification) => {
      const fullUrl = resolveNotificationTargetUrl(
        initialNotification?.notification?.data,
      );
      if (fullUrl) {
        navigateToUrl(fullUrl);
      }
    });

    // When the app is running in the background and opened via a notification
    const unsubscribeNotificationOpened = messaging().onNotificationOpenedApp(
      (remoteMessage) => {
        const fullUrl = resolveNotificationTargetUrl(remoteMessage?.data);
        if (fullUrl) {
          navigateToUrl(fullUrl);
        }
      },
    );

    const unsubscribeNotifeeForeground = notifee.onForegroundEvent(
      ({ type, detail }) => {
        if (type !== EventType.PRESS) {
          return;
        }

        const fullUrl = resolveNotificationTargetUrl(detail.notification?.data);
        if (fullUrl) {
          navigateToUrl(fullUrl);
        }
      },
    );

    // When the app is in the foreground
    const unsubscribeMessage = messaging().onMessage(async (remoteMessage) => {
      await displaySystemNotification(remoteMessage);
    });

    return () => {
      unsubscribeNotificationOpened();
      unsubscribeNotifeeForeground();
      unsubscribeMessage();
    };
  }, [navigateToUrl, resolveNotificationTargetUrl]);

  // Save FCM token to backend when both tokens are available
  useEffect(() => {
    if (!fcmToken || !sessionToken) {
      return;
    }

    const saveFcmToken = async () => {
      const saveKey = `${sessionToken}:${fcmToken}`;
      if (lastSavedFcmKeyRef.current === saveKey) {
        return;
      }

      try {
        const response = await fetch(FCM_TOKEN_SAVE_URL, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${sessionToken}`,
          },
          body: JSON.stringify({
            token: fcmToken,
            platform: "mobile",
          }),
        });

        if (!response.ok) {
          const errorText = await response.text();
          throw new Error(
            `Save FCM token failed (${response.status}): ${errorText}`,
          );
        }

        lastSavedFcmKeyRef.current = saveKey;
        console.log("FCM token saved successfully.");
      } catch (error) {
        console.error("Failed to save FCM token:", error);
      }
    };

    saveFcmToken();
  }, [fcmToken, sessionToken]);

  useEffect(() => {
    if (Platform.OS !== "android") {
      return;
    }

    void (async () => {
      try {
        const permissions = [
          PermissionsAndroid.PERMISSIONS.CAMERA,
          PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
          PermissionsAndroid.PERMISSIONS.READ_MEDIA_IMAGES,
          PermissionsAndroid.PERMISSIONS.READ_MEDIA_VIDEO,
        ];
        if (Platform.Version >= 33) {
          permissions.push(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
        }
        await PermissionsAndroid.requestMultiple(permissions);
      } catch {
        // Ignore permission request failures and let the website retry if needed.
      }
    })();
  }, []);

  useEffect(() => {
    if (Platform.OS !== "android") {
      return;
    }

    const subscription = BackHandler.addEventListener(
      "hardwareBackPress",
      () => {
        if (backNavigationLockRef.current) {
          return true;
        }

        backNavigationLockRef.current = true;
        const activeUrl = currentUrlRef.current;

        if ((canGoBackRef.current || canGoBack) && webViewRef.current) {
          webViewRef.current.goBack();
          releaseBackNavigationLock();
          return true;
        }

        if (!isRootUrl(activeUrl)) {
          navigateToUrl(WEBSITE_URL);
          releaseBackNavigationLock();
          return true;
        }

        const now = Date.now();
        if (now - lastBackPressRef.current < BACK_EXIT_TIMEOUT_MS) {
          BackHandler.exitApp();
          return true;
        }

        lastBackPressRef.current = now;
        ToastAndroid.show("Press again to exit", ToastAndroid.SHORT);
        releaseBackNavigationLock();
        return true;
      },
    );

    return () => {
      subscription.remove();
      if (backNavigationTimerRef.current) {
        clearTimeout(backNavigationTimerRef.current);
        backNavigationTimerRef.current = null;
      }
      backNavigationLockRef.current = false;
    };
  }, [canGoBack, navigateToUrl, releaseBackNavigationLock]);

  const openExternalUrl = useCallback(async (url: string) => {
    try {
      if (url.startsWith("intent://")) {
        const appUrl = toAndroidIntentAppUrl(url);
        if (appUrl) {
          const canOpenAppUrl = await Linking.canOpenURL(appUrl);
          if (canOpenAppUrl) {
            await Linking.openURL(appUrl);
            return;
          }
        }

        const fallbackUrl = parseIntentFallbackUrl(url);
        if (fallbackUrl) {
          await Linking.openURL(fallbackUrl);
        }
        return;
      }

      const supported = await Linking.canOpenURL(url);
      if (
        supported ||
        url.startsWith("http://") ||
        url.startsWith("https://")
      ) {
        await Linking.openURL(url);
      }
    } catch {
      // Ignore unsupported external handoff failures.
    }
  }, []);

  const handleMessage = useCallback(
    async (event: WebViewMessageEvent) => {
      if (event.nativeEvent.data === WEB_READY_SIGNAL) {
        if (!hasHiddenSplashRef.current) {
          hasHiddenSplashRef.current = true;
          setIsInitialWebReady(true);

          try {
            await SplashScreen.hideAsync();
          } catch {
            // Ignore duplicate hide attempts during dev refreshes.
          }
        }
        return;
      }

      let message: WebMessage | null = null;

      try {
        message = JSON.parse(event.nativeEvent.data) as WebMessage;
      } catch {
        return;
      }

      switch (message?.type) {
        case "native-share": {
          const title = message.payload?.title?.trim() || "Share";
          const text = message.payload?.text?.trim() || "";
          const url = message.payload?.url?.trim() || WEBSITE_URL;
          const shareMessage = [text, url].filter(Boolean).join(" ").trim();

          try {
            await Share.share({
              title,
              message: shareMessage || url,
              url,
            });
          } catch {
            // Ignore cancelled or unsupported share-sheet failures.
          }
          break;
        }

        case "auth-token": {
          const token = message.payload?.token;
          if (token) {
            console.log("Website auth token detected.");
            setSessionToken(token);
          }
          break;
        }

        case "logout": {
          if (fcmToken && sessionToken) {
            try {
              await fetch(`${FCM_TOKEN_REMOVE_BASE_URL}/${fcmToken}`, {
                method: "DELETE",
                headers: {
                  Authorization: `Bearer ${sessionToken}`,
                },
              });
            } catch (error) {
              console.error("Failed to remove FCM token on logout:", error);
            }
          }
          setSessionToken(null);
          break;
        }
      }
    },
    [fcmToken, sessionToken],
  );

  const handleShouldStartLoad = useCallback(
    (request: ShouldStartLoadRequest) => {
      const url = request.url;
      const normalizedUrl = url.toLowerCase();

      if (
        normalizedUrl.startsWith("about:blank") ||
        normalizedUrl.startsWith("blob:") ||
        normalizedUrl.startsWith("data:")
      ) {
        return true;
      }

      if (EXTERNAL_SCHEMES.some((scheme) => normalizedUrl.startsWith(scheme))) {
        void openExternalUrl(url);
        return false;
      }

      return true;
    },
    [openExternalUrl],
  );

  return (
    <View style={styles.container}>
      <WebView
        ref={webViewRef}
        source={webViewSource}
        userAgent={WEBVIEW_USER_AGENT}
        style={[styles.webview, !isInitialWebReady ? styles.webviewHidden : null]}
        originWhitelist={["https://*", "http://*"]}
        cacheEnabled
        cacheMode="LOAD_DEFAULT"
        javaScriptEnabled
        domStorageEnabled
        geolocationEnabled
        allowFileAccess
        allowsProtectedMedia
        sharedCookiesEnabled
        thirdPartyCookiesEnabled
        allowsInlineMediaPlayback
        mediaPlaybackRequiresUserAction={false}
        mediaCapturePermissionGrantType="grantIfSameHostElsePrompt"
        javaScriptCanOpenWindowsAutomatically
        setSupportMultipleWindows
        mixedContentMode="compatibility"
        androidLayerType="hardware"
        overScrollMode="never"
        scrollEnabled
        nestedScrollEnabled
        bounces={false}
        showsVerticalScrollIndicator={false}
        showsHorizontalScrollIndicator={false}
        decelerationRate="normal"
        startInLoadingState
        injectedJavaScriptBeforeContentLoaded={INJECTED_BRIDGE}
        onLoadEnd={() => {
          webViewRef.current?.injectJavaScript(
            "window.__TASTIZO_SYNC_AUTH_TOKEN__ && window.__TASTIZO_SYNC_AUTH_TOKEN__(); true;",
          );
        }}
        onNavigationStateChange={syncNavigationState}
        onLoadProgress={({ nativeEvent }) => {
          syncNavigationState(nativeEvent);
        }}
        onMessage={(event) => {
          void handleMessage(event);
        }}
        onShouldStartLoadWithRequest={handleShouldStartLoad}
        onOpenWindow={(event) => {
          const targetUrl = event.nativeEvent.targetUrl;
          if (!targetUrl) {
            return;
          }

          const normalizedUrl = targetUrl.toLowerCase();
          if (
            EXTERNAL_SCHEMES.some((scheme) => normalizedUrl.startsWith(scheme))
          ) {
            void openExternalUrl(targetUrl);
            return;
          }

          navigateToUrl(targetUrl);
        }}
        renderLoading={() => (
          <View style={styles.stateScreen}>
            <ActivityIndicator size="large" color="#111111" />
            <Text style={styles.stateText}>Loading Tastizo...</Text>
          </View>
        )}
        renderError={() => (
          <View style={styles.stateScreen}>
            <Text style={styles.errorTitle}>Website failed to load</Text>
            <Text style={styles.stateText}>
              Please check your internet connection and try again.
            </Text>
          </View>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#ffffff",
  },
  webview: {
    flex: 1,
    backgroundColor: "#ffffff",
  },
  webviewHidden: {
    opacity: 0,
  },
  stateScreen: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#ffffff",
    padding: 24,
  },
  stateText: {
    marginTop: 12,
    color: "#444444",
    fontSize: 15,
    textAlign: "center",
  },
  errorTitle: {
    color: "#111111",
    fontSize: 24,
    fontWeight: "700",
    textAlign: "center",
  },
});
