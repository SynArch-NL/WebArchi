import java.nio.file.*;
import java.util.*;
import org.commonmark.Extension;
import org.commonmark.ext.autolink.AutolinkExtension;
import org.commonmark.ext.gfm.strikethrough.StrikethroughExtension;
import org.commonmark.ext.gfm.tables.TablesExtension;
import org.commonmark.ext.ins.InsExtension;
import org.commonmark.node.*;
import org.commonmark.parser.Parser;
import org.commonmark.renderer.NodeRenderer;
import org.commonmark.renderer.text.*;

// The text conversion of Archi's MarkdownConverter (com.archimatetool.markdown), to find out what
// it gives for inputs read from a file: inputs separated by a line "=====", outputs likewise.
public class MarkdownTextOracle {
    public static void main(String[] args) throws Exception {
        List<Extension> extensions = List.of(AutolinkExtension.create(), InsExtension.create(),
                StrikethroughExtension.create(), TablesExtension.create());
        Parser parser = Parser.builder().extensions(extensions).build();
        TextContentNodeRendererFactory factory = context -> new NodeRenderer() {
            public Set<Class<? extends Node>> getNodeTypes() {
                return Set.of(Link.class, HtmlInline.class, HtmlBlock.class);
            }
            public void render(Node node) {
                if(node instanceof Link link) {
                    String destination = link.getDestination();
                    if(destination != null && !destination.isEmpty()) {
                        context.getWriter().write(destination);
                    }
                }
            }
        };
        TextContentRenderer renderer = TextContentRenderer.builder().extensions(extensions)
                .lineBreakRendering(LineBreakRendering.SEPARATE_BLOCKS).nodeRendererFactory(factory).build();
        String all = Files.readString(Path.of(args[0]));
        StringBuilder out = new StringBuilder();
        for(String input : all.split("\n=====\n", -1)) {
            String text = input.isBlank() ? input : renderer.render(parser.parse(input));
            out.append(text).append("\n=====\n");
        }
        Files.writeString(Path.of(args[1]), out.toString());
    }
}
