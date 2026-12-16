// Run in source-file mode, using Saxon-HE from a local KoSIT installation.
// The input stays on stdin. No invoice file, URL or raw Java exception in the report.
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.util.Base64;
import javax.xml.XMLConstants;
import javax.xml.parsers.DocumentBuilderFactory;
import javax.xml.transform.*;
import javax.xml.transform.dom.DOMSource;
import javax.xml.transform.sax.SAXResult;
import javax.xml.transform.stream.StreamSource;
import javax.xml.validation.SchemaFactory;
import org.w3c.dom.Document;
import org.xml.sax.*;
import org.xml.sax.helpers.DefaultHandler;

class France {
    static final String SVRL = "http://purl.oclc.org/dsdl/svrl";
    static int count;
    static String encode(String value) {
        String s = value == null ? "" : value;
        return Base64.getEncoder().encodeToString(s.substring(0,Math.min(s.length(),1200)).getBytes(StandardCharsets.UTF_8));
    }
    static void report(String phase, String rule, String level, String location, String message) {
        // Return all counts even when the first 200 findings have filled the response.
        if (++count <= 200)
            System.out.println(phase+"\t"+encode(rule)+"\t"+encode(level)+"\t"+encode(location)+"\t"+encode(message));
    }
    static class Svrl extends DefaultHandler {
        final String phase;
        String rule, level, location;
        boolean started, text, fired;
        int fatals;
        StringBuilder buffer;
        Svrl(String phase) { this.phase = phase; }
        @Override public void startElement(String uri, String name, String q, Attributes a) {
            if (!SVRL.equals(uri)) return;
            if ("schematron-output".equals(name)) started = true;
            if ("fired-rule".equals(name)) fired = true;
            if ("failed-assert".equals(name) || "successful-report".equals(name)) {
                rule = a.getValue("id");
                level = a.getValue("flag");
                if (level == null || level.isBlank()) level = "fatal";
                location = a.getValue("location");
                buffer = new StringBuilder();
            } else if (buffer != null && "text".equals(name)) text = true;
        }
        @Override public void characters(char[] ch, int start, int length) {
            if (text && buffer.length() < 1200) buffer.append(ch, start, Math.min(length,1200-buffer.length()));
        }
        @Override public void endElement(String uri, String name, String q) {
            if (!SVRL.equals(uri)) return;
            if ("text".equals(name)) text = false;
            if ("failed-assert".equals(name) || "successful-report".equals(name)) {
                if (!"warning".equalsIgnoreCase(level) && !"information".equalsIgnoreCase(level)) fatals++;
                report(phase,rule,level,location,buffer.toString().replaceAll("\\s+"," ").trim());
                buffer = null;
            }
        }
    }
    static int transform(Document doc, Path stylesheet, String phase) throws Exception {
        TransformerFactory factory = TransformerFactory.newInstance("net.sf.saxon.TransformerFactoryImpl", France.class.getClassLoader());
        factory.setFeature(XMLConstants.FEATURE_SECURE_PROCESSING, true);
        factory.setURIResolver((href, base) -> {
            Path allowed = stylesheet.resolveSibling(stylesheet.getFileName().toString().replace(".xslt","_codedb.xml"));
            if (href.equals(allowed.getFileName().toString()) && href.startsWith("FACTUR-X_"))
                return new StreamSource(allowed.toFile());
            throw new TransformerException("External resources disabled");
        });
        Transformer transformer = factory.newTransformer(new StreamSource(stylesheet.toFile()));
        Svrl handler = new Svrl(phase);
        transformer.transform(new DOMSource(doc),new SAXResult(handler));
        if (!handler.started || !handler.fired) throw new IllegalStateException("No rules ran");
        return handler.fatals;
    }
    public static void main(String[] args) throws Exception {
        DocumentBuilderFactory factory = DocumentBuilderFactory.newDefaultInstance();
        factory.setNamespaceAware(true);
        factory.setFeature(XMLConstants.FEATURE_SECURE_PROCESSING,true);
        factory.setFeature("http://apache.org/xml/features/disallow-doctype-decl",true);
        factory.setXIncludeAware(false);
        factory.setExpandEntityReferences(false);
        factory.setAttribute(XMLConstants.ACCESS_EXTERNAL_DTD,"");
        factory.setAttribute(XMLConstants.ACCESS_EXTERNAL_SCHEMA,"");
        InputSource input = new InputSource(System.in);
        input.setEncoding("UTF-8");
        Document doc = factory.newDocumentBuilder().parse(input);
        SchemaFactory sf = SchemaFactory.newDefaultInstance();
        sf.setFeature(XMLConstants.FEATURE_SECURE_PROCESSING,true);
        sf.setProperty(XMLConstants.ACCESS_EXTERNAL_DTD,"");
        sf.setProperty(XMLConstants.ACCESS_EXTERNAL_SCHEMA,"file");
        var validator = sf.newSchema(Path.of(args[0]).toFile()).newValidator();
        validator.setProperty(XMLConstants.ACCESS_EXTERNAL_DTD,"");
        validator.setProperty(XMLConstants.ACCESS_EXTERNAL_SCHEMA,"");
        try {
            validator.validate(new DOMSource(doc));
        } catch (SAXParseException e) {
            report("xsd","XSD","fatal","",e.getMessage());
            System.out.println("DONE\t1\t1\txsd");
            return;
        }
        int errors=transform(doc,Path.of(args[1]),"profile")+transform(doc,Path.of(args[2]),"france");
        System.out.println("DONE\t"+count+"\t"+errors+"\tall");
    }
}
