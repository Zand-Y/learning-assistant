import WebKit
import AppKit
let app=NSApplication.shared
app.setActivationPolicy(.prohibited)
class Verify:NSObject,WKScriptMessageHandler {
    func userContentController(_ u:WKUserContentController,didReceive msg:WKScriptMessage) {
        let response=msg.body as! String
        print(response)
        exit(response.hasPrefix("PASS") ? 0:1)
    }
}
let cfg=WKWebViewConfiguration()
cfg.websiteDataStore=WKWebsiteDataStore.nonPersistent()
let handler=Verify()
cfg.userContentController.add(handler,name:"test")
let popup=CommandLine.arguments.contains("--popup")
let web=WKWebView(frame:CGRect(x:0,y:0,width:popup ? 342 : 1100,height:popup ? 600 : 850),configuration:cfg)
func read(_ path:String) throws ->String {
    return try String(contentsOfFile:path,encoding:.utf8)
}
let parts=["utils/config","utils/records","utils/activity"]+(popup ? [] : ["ui/logo","ui/styles","ui/records","ui/panel"])
let scripts=try parts.map{try read($0+".js")}.joined(separator:"\n")
let error="window.onerror=(m,s,l)=>webkit.messageHandlers.test.postMessage(m+' line '+l);"
let html:String
if popup {
    let body=try read("popup/popup.html").components(separatedBy:"<script")[0]
        .replacingOccurrences(of:"<link rel=\"stylesheet\" href=\"popup.css\">",with:"<style>"+read("popup/popup.css")+"</style>")
    html=try body+"<script>"+error+scripts+"\n"+read("tests/popup-ui.js")+"\n"+read("popup/popup.js")+"</script>"
} else {
    html=try "<!doctype html><body><script>"+error+scripts+"\n"+read("tests/records-ui.js")+"</script>"
}
web.loadHTMLString(html,baseURL:nil)
DispatchQueue.main.asyncAfter(deadline:.now()+20){print("Timeout");exit(2)}
app.run()
