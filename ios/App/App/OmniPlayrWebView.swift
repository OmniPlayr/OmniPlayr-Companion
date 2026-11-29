import Capacitor
import UIKit
import WebKit

final class CompanionBridgeViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(OmniPlayrWebViewPlugin())
    }
}

@objc(OmniPlayrWebViewPlugin)
final class OmniPlayrWebViewPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "OmniPlayrWebViewPlugin"
    let jsName = "OmniPlayrWebView"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "open", returnType: CAPPluginReturnPromise)
    ]

    @objc func open(_ call: CAPPluginCall) {
        let tokenKeys = [
            "access_token": "accessToken",
            "refresh_token": "refreshToken",
            "access_token_expires": "accessTokenExpires",
            "refresh_token_expires": "refreshTokenExpires"
        ]
        var session = [String: String]()
        for (storageKey, callKey) in tokenKeys {
            guard let value = call.getString(callKey), !value.isEmpty else {
                call.reject("Missing server connection information: \(callKey)")
                return
            }
            session[storageKey] = value
        }
        guard let address = call.getString("frontendUrl"), let frontend = URL(string: address),
              let origin = webOrigin(frontend),
              let backend = call.getString("backendUrl"), let backendURL = URL(string: backend),
              webOrigin(backendURL) != nil,
              let scriptURL = Bundle.main.url(forResource: "backend-routing", withExtension: "js"),
              let routingScript = try? String(contentsOf: scriptURL, encoding: .utf8),
              let arguments = try? json([backend, origin]),
              let encodedSession = try? json(session) else {
            call.reject("Unable to initialize the server connection.")
            return
        }
        let serverName = call.getString("serverName") ?? "OmniPlayr"
        let authScript = """
            if (location.origin === \(arguments)[1]) {
                for (const [key, value] of Object.entries(\(encodedSession))) localStorage.setItem(key, value);
                if (location.pathname === '/login' || location.pathname === '/login/') {
                    history.replaceState(null, '', '/');
                }
            }
            """
        let logo = Bundle.main.url(forResource: "logo", withExtension: "svg")
            .flatMap { try? Data(contentsOf: $0).base64EncodedString() } ?? ""
        let routing = """
            \(routingScript)
            (...\(arguments));
            if (location.origin === \(arguments)[1]) {
                if (navigator.audioSession) navigator.audioSession.type = 'playback';
                const session = navigator.mediaSession;
                const metadata = session && Object.getOwnPropertyDescriptor(Object.getPrototypeOf(session), 'metadata');
                const logo = '\(logo)';
                if (metadata?.set) {
                    Object.defineProperty(session, 'metadata', {
                        get() { return metadata.get.call(session); },
                        set(value) {
                            if (value) {
                                if (!value.title) value.title = 'OmniPlayr';
                                if (!value.artwork.length && logo) {
                                    value.artwork = [{ src: 'data:image/svg+xml;base64,' + logo, type: 'image/svg+xml' }];
                                }
                            }
                            metadata.set.call(session, value);
                        }
                    });
                }
                if (session?.setPositionState) {
                    const observed = new WeakSet();
                    let activeAudio;
                    function updatePosition() {
                        if (!activeAudio) return;
                        const { duration, currentTime, playbackRate } = activeAudio;
                        if (!(Number.isFinite(duration) && duration > 0 && playbackRate > 0)) {
                            session.setPositionState();
                            return;
                        }
                        session.setPositionState({
                            duration, playbackRate, position: Math.min(currentTime, duration),
                        });
                    }
                    function observe(audio) {
                        if (observed.has(audio)) return;
                        observed.add(audio);
                        audio.addEventListener('playing', () => {
                            activeAudio = audio;
                            updatePosition();
                        });
                        for (const event of ['durationchange', 'seeked', 'ratechange', 'pause', 'emptied']) {
                            audio.addEventListener(event, () => {
                                if (audio === activeAudio) updatePosition();
                            });
                        }
                    }
                    const play = HTMLMediaElement.prototype.play;
                    HTMLMediaElement.prototype.play = function (...args) {
                        if (this instanceof HTMLAudioElement) observe(this);
                        return play.apply(this, args);
                    };
                    document.addEventListener('playing', event => {
                        if (!(event.target instanceof HTMLAudioElement)) return;
                        observe(event.target);
                        activeAudio = event.target;
                        updatePosition();
                    }, true);
                }
            }
            """

        DispatchQueue.main.async { [weak self] in
            guard let presenter = self?.bridge?.viewController, presenter.presentedViewController == nil else {
                call.reject("Unable to open OmniPlayr.")
                return
            }
            let browser = ServerViewController(
                frontend: frontend, origin: origin, serverName: serverName,
                routing: routing, auth: authScript
            )
            let navigation = UINavigationController(rootViewController: browser)
            navigation.modalPresentationStyle = .fullScreen
            presenter.present(navigation, animated: true) { call.resolve() }
        }
    }
}

private func json(_ value: Any) throws -> String {
    String(decoding: try JSONSerialization.data(withJSONObject: value), as: UTF8.self)
}

private func webOrigin(_ url: URL) -> String? {
    guard let parts = URLComponents(url: url, resolvingAgainstBaseURL: false),
          let scheme = parts.scheme?.lowercased(), scheme == "http" || scheme == "https",
          let host = url.host?.lowercased(), !host.isEmpty,
          parts.user == nil, parts.password == nil else { return nil }
    let defaultPort = scheme == "https" ? 443 : 80
    let port = parts.port.flatMap { $0 == defaultPort ? nil : ":\($0)" } ?? ""
    let formattedHost = host.contains(":") && !host.hasPrefix("[") ? "[\(host)]" : host
    return "\(scheme)://\(formattedHost)\(port)"
}

private final class ServerViewController: UIViewController, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate {
    private let frontend: URL
    private let origin: String
    private let serverName: String
    private let auth: String
    private let routing: WKUserScript
    private let webView: WKWebView
    private let spinner = UIActivityIndicatorView(style: .large)
    private var didConnect = false
    private var activeNavigation: WKNavigation?
    private var downloads = [WKDownload: URL]()
    private var popups = Set<WKWebView>()

    init(frontend: URL, origin: String, serverName: String, routing: String, auth: String) {
        self.frontend = frontend
        self.origin = origin
        self.serverName = serverName
        self.auth = auth
        self.routing = WKUserScript(source: routing, injectionTime: .atDocumentStart, forMainFrameOnly: true)
        let configuration = WKWebViewConfiguration()
        configuration.allowsInlineMediaPlayback = true
        configuration.mediaTypesRequiringUserActionForPlayback = []
        webView = WKWebView(frame: .zero, configuration: configuration)
        super.init(nibName: nil, bundle: nil)
    }

    required init?(coder: NSCoder) {
        fatalError("Use init(frontend:origin:serverName:routing:auth:)")
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        title = serverName
        view.backgroundColor = .systemBackground
        navigationItem.leftBarButtonItem = UIBarButtonItem(
            image: UIImage(systemName: "chevron.backward"), style: .plain, target: self, action: #selector(goBack)
        )
        navigationItem.leftBarButtonItem?.accessibilityLabel = "Back"
        navigationItem.leftBarButtonItem?.isEnabled = false
        navigationItem.rightBarButtonItem = UIBarButtonItem(
            barButtonSystemItem: .close, target: self, action: #selector(close)
        )

        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.allowsBackForwardNavigationGestures = true
        webView.translatesAutoresizingMaskIntoConstraints = false
        spinner.translatesAutoresizingMaskIntoConstraints = false
        spinner.accessibilityLabel = "Connecting to \(serverName)"
        view.addSubview(webView)
        view.addSubview(spinner)
        let safeArea = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            webView.topAnchor.constraint(equalTo: safeArea.topAnchor),
            webView.bottomAnchor.constraint(equalTo: safeArea.bottomAnchor),
            webView.leadingAnchor.constraint(equalTo: safeArea.leadingAnchor),
            webView.trailingAnchor.constraint(equalTo: safeArea.trailingAnchor),
            spinner.centerXAnchor.constraint(equalTo: safeArea.centerXAnchor),
            spinner.centerYAnchor.constraint(equalTo: safeArea.centerYAnchor)
        ])

        let scripts = webView.configuration.userContentController
        scripts.addUserScript(routing)
        scripts.addUserScript(WKUserScript(source: auth, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        connect()
    }

    @objc private func goBack() {
        webView.goBack()
    }

    @objc private func close() {
        if !downloads.isEmpty {
            showMessage("Download in progress", "Wait for the file to finish saving before closing the server.")
            return
        }
        dismiss(animated: true)
    }

    private func connect() {
        spinner.startAnimating()
        webView.load(URLRequest(url: frontend))
    }

    func webView(
        _ view: WKWebView, decidePolicyFor action: WKNavigationAction,
        decisionHandler: @escaping @MainActor @Sendable (WKNavigationActionPolicy) -> Void
    ) {
        guard let url = action.request.url else {
            decisionHandler(view === webView && action.targetFrame == nil ? .allow : .cancel)
            return
        }
        if view !== webView {
            if url.absoluteString == "about:blank" {
                decisionHandler(.allow)
            } else {
                decisionHandler(.cancel)
                routePopup(action.request)
                popups.remove(view)
            }
            return
        }
        if action.targetFrame?.isMainFrame == false {
            decisionHandler(.allow)
            return
        }
        if action.shouldPerformDownload, action.sourceFrame.isMainFrame,
           action.sourceFrame.request.url.flatMap(webOrigin) == origin {
            decisionHandler(.download)
            return
        }
        // New windows are routed by the UI delegate using the request's source frame.
        if action.targetFrame == nil || webOrigin(url) == origin {
            decisionHandler(.allow)
            return
        }
        decisionHandler(.cancel)
        if action.sourceFrame.isMainFrame, action.sourceFrame.request.url.flatMap(webOrigin) == origin,
           action.request.httpMethod == "GET", didConnect || action.navigationType == .linkActivated {
            openExternal(url)
        } else if !didConnect {
            showConnectionError("The server redirected to a different address. Check the saved server URL.")
        }
    }

    func webView(
        _ view: WKWebView, decidePolicyFor response: WKNavigationResponse,
        decisionHandler: @escaping @MainActor @Sendable (WKNavigationResponsePolicy) -> Void
    ) {
        guard response.isForMainFrame else {
            decisionHandler(.allow)
            return
        }
        let http = response.response as? HTTPURLResponse
        if let status = http?.statusCode, status >= 400 {
            decisionHandler(.cancel)
            showConnectionError("\(serverName) returned HTTP \(status).")
            return
        }
        let disposition = http?.value(forHTTPHeaderField: "Content-Disposition") ?? ""
        let attachment = disposition.split(separator: ";").first?.trimmingCharacters(in: .whitespaces).lowercased()
        decisionHandler(attachment == "attachment" || !response.canShowMIMEType ? .download : .allow)
    }

    func webView(
        _ view: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
        for action: WKNavigationAction, windowFeatures: WKWindowFeatures
    ) -> WKWebView? {
        guard view === webView, action.targetFrame == nil, action.sourceFrame.isMainFrame,
              action.sourceFrame.request.url.flatMap(webOrigin) == origin else { return nil }
        if action.request.url?.absoluteString == "about:blank" || action.request.url == nil {
            let popup = WKWebView(frame: .zero, configuration: configuration)
            popup.navigationDelegate = self
            popup.uiDelegate = self
            popups.insert(popup)
            DispatchQueue.main.asyncAfter(deadline: .now() + 120) { [weak self, weak popup] in
                if let popup = popup { self?.popups.remove(popup) }
            }
            return popup
        }
        routePopup(action.request)
        return nil
    }

    func webViewDidClose(_ webView: WKWebView) {
        popups.remove(webView)
    }

    private func routePopup(_ request: URLRequest) {
        guard let url = request.url, request.httpMethod == "GET" else { return }
        if webOrigin(url) == origin {
            webView.load(request)
        } else {
            openExternal(url)
        }
    }

    private func openExternal(_ url: URL) {
        guard webOrigin(url) != nil else { return }
        UIApplication.shared.open(url, options: [:]) { [weak self] opened in
            if !opened { self?.showMessage("Couldn't open the link", "The browser could not open this address.") }
        }
    }

    func webView(_ view: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
        if view === webView { activeNavigation = navigation }
    }

    func webView(_ view: WKWebView, didCommit navigation: WKNavigation!) {
        guard view === webView else { return }
        if !didConnect, view.url.flatMap(webOrigin) == origin {
            didConnect = true
            let scripts = view.configuration.userContentController
            scripts.removeAllUserScripts()
            scripts.addUserScript(routing)
        }
        spinner.stopAnimating()
        navigationItem.leftBarButtonItem?.isEnabled = view.canGoBack
    }

    func webView(_ view: WKWebView, didFinish navigation: WKNavigation!) {
        if view === webView { navigationItem.leftBarButtonItem?.isEnabled = view.canGoBack }
    }

    func webView(_ view: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        handleNavigationError(view, navigation: navigation, error: error)
    }

    func webView(_ view: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        handleNavigationError(view, navigation: navigation, error: error)
    }

    private func handleNavigationError(_ view: WKWebView, navigation: WKNavigation?, error: Error) {
        let failure = error as NSError
        guard view === webView, navigation === activeNavigation,
              failure.domain != NSURLErrorDomain || failure.code != NSURLErrorCancelled,
              !(failure.domain == "WebKitErrorDomain" && failure.code == 102) else { return }
        showConnectionError(failure.localizedDescription)
    }

    private func showConnectionError(_ message: String) {
        spinner.stopAnimating()
        guard presentedViewController == nil else { return }
        let alert = UIAlertController(title: "Couldn't connect", message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "Close", style: .cancel) { [weak self] _ in self?.close() })
        alert.addAction(UIAlertAction(title: "Try Again", style: .default) { [weak self] _ in self?.connect() })
        present(alert, animated: true)
    }

    func webView(_ view: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = self
    }

    func webView(_ view: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) {
        download.delegate = self
    }

    func download(
        _ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String,
        completionHandler: @escaping @MainActor @Sendable (URL?) -> Void
    ) {
        do {
            let files = FileManager.default
            let folder = try files.url(for: .documentDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
                .appendingPathComponent("Downloads", isDirectory: true)
            try files.createDirectory(at: folder, withIntermediateDirectories: true)
            let forbidden = CharacterSet.controlCharacters.union(CharacterSet(charactersIn: "/\\:"))
            let safeName = suggestedFilename.components(separatedBy: forbidden).joined(separator: "_")
                .trimmingCharacters(in: .whitespacesAndNewlines)
            let name = safeName.isEmpty || safeName == "." || safeName == ".." ? "download" : safeName
            let stem = (name as NSString).deletingPathExtension
            let ext = (name as NSString).pathExtension
            var destination = folder.appendingPathComponent(name, isDirectory: false)
            var suffix = 2
            while files.fileExists(atPath: destination.path) || downloads.values.contains(destination) {
                let candidate = "\(stem) (\(suffix))" + (ext.isEmpty ? "" : ".\(ext)")
                destination = folder.appendingPathComponent(candidate, isDirectory: false)
                suffix += 1
            }
            downloads[download] = destination
            completionHandler(destination)
        } catch {
            completionHandler(nil)
            showMessage("Couldn't save the download", error.localizedDescription)
        }
    }

    func downloadDidFinish(_ download: WKDownload) {
        guard let file = downloads.removeValue(forKey: download) else { return }
        showMessage("Download saved", "\(file.lastPathComponent) is in Files → On My iPhone or iPad → OmniPlayr → Downloads.")
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        if let file = downloads.removeValue(forKey: download) {
            try? FileManager.default.removeItem(at: file)
        }
        showMessage("Couldn't save the download", error.localizedDescription)
    }

    private func showMessage(_ title: String, _ message: String) {
        guard presentedViewController == nil, view.window != nil else { return }
        let alert = UIAlertController(title: title, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "OK", style: .default))
        present(alert, animated: true)
    }
}
