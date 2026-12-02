#include %occStatus
Class InteropTools.Installer Extends %RegisteredObject
{

ClassMethod Install(directory As %String, namespace As %String = "USER", url As %String = "/ui/interop/rule-editor") As %Status
{
    Set dtlUrl = "/ui/interop/dtl-editor"
    If '##class(%File).DirectoryExists(directory) {
        Quit $SYSTEM.Status.Error(5001, "The extracted package web directory must exist on the IRIS server.")
    }
    If '##class(%File).Exists(directory_"/index.html") || '##class(%File).Exists(directory_"/dtl-editor/index.html") {
        Quit $SYSTEM.Status.Error(5001, "The directory must contain the built Rule Editor and DTL Editor applications.")
    }
    If $Extract(url)'="/" || url=dtlUrl {
        Quit $SYSTEM.Status.Error(5001, "The Rule Editor URL must start with / and differ from the DTL Editor URL.")
    }
    New $Namespace
    Set $Namespace = "%SYS"
    If '##class(%SYS.Namespace).Exists(namespace) {
        Quit $SYSTEM.Status.Error(5001, "The target namespace does not exist.")
    }
    If ##class(Security.Applications).Exists(url) || ##class(Security.Applications).Exists(dtlUrl) {
        Quit $SYSTEM.Status.Error(5001, "One of the web applications already exists; update its files or choose a different Rule Editor URL.")
    }
    Set properties("Namespace") = namespace
    Set properties("Directory") = directory
    Set properties("Enabled") = 1
    Set properties("CSPZENEnabled") = 1
    Set properties("AutheEnabled") = 64
    Set properties("ServeFiles") = 1
    Set properties("Recurse") = 1
    Set properties("UseCookies") = 2
    Set properties("CookiePath") = url
    Set sc = ##class(Security.Applications).Create(url, .properties)
    If $$$ISERR(sc) Quit sc
    Kill properties
    Set properties("Namespace") = namespace
    Set properties("Directory") = directory_"/dtl-editor"
    Set properties("Enabled") = 1
    Set properties("CSPZENEnabled") = 1
    Set properties("AutheEnabled") = 64
    Set properties("ServeFiles") = 1
    Set properties("Recurse") = 1
    Set properties("UseCookies") = 2
    Set properties("CookiePath") = dtlUrl
    Quit ##class(Security.Applications).Create(dtlUrl, .properties)
}

}