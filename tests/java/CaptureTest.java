package org.nesvilab.fragpipe;

import static org.junit.Assert.assertEquals;
import java.awt.event.ActionEvent;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.HashMap;
import javax.swing.JTabbedPane;
import org.junit.BeforeClass;
import org.junit.Test;
import org.nesvilab.fragpipe.api.FragpipeCacheUtils;
import org.nesvilab.fragpipe.api.PropsFile;
import org.nesvilab.fragpipe.tabs.TabWorkflow;
import org.nesvilab.fragpipe.tabs.TabWorkflowSortedSelectionTest;
import org.nesvilab.fragpipe.tools.tmtintegrator.TmtAnnotationTable;
import org.nesvilab.fragpipe.tools.tmtintegrator.TmtiPanel;
import org.nesvilab.utils.swing.PanelTestSupport;

/** UI-only reference capture for the pinned FragPipe 25.0 source archive. */
public final class CaptureTest {
    static final Path OUT = Path.of(System.getProperty("capture.dir"));

    @BeforeClass
    @SuppressWarnings("removal")
    public static void isolate() {
        if (java.awt.GraphicsEnvironment.isHeadless()) throw new AssertionError("Swing display required");
        assertEquals("reference.NoProcesses", System.getSecurityManager().getClass().getName());
    }

    @Test
    public void sortedSelection() throws Exception {
        var test = new TabWorkflowSortedSelectionTest();
        TabWorkflowSortedSelectionTest.tmp.create();
        try {
            TabWorkflowSortedSelectionTest.buildTheTab();
            var field = TabWorkflowSortedSelectionTest.class.getDeclaredField("tab");
            field.setAccessible(true);
            var tab = (TabWorkflow) field.get(null);
            test.addTheFiles();
            test.setDataTypeChangesTheFilesSelectedInATableSortedByPath();
            save(tab, "ascending");
            test.addTheFiles();
            test.setDataTypeChangesTheFileSelectedInATableSortedByPathDescending();
            save(tab, "descending");
            test.addTheFiles();
            test.removeSelectedRemovesTheFilesSelectedInATableSortedByPath();
            save(tab, "remove");
        } finally {
            TabWorkflowSortedSelectionTest.cleanUp();
            TabWorkflowSortedSelectionTest.tmp.delete();
        }
    }

    private static void save(TabWorkflow tab, String name) throws Exception {
        Path output = OUT.resolve(name + ".fp-manifest");
        PanelTestSupport.settle(() -> {
            try {
                tab.manifestSave(output);
            } catch (IOException ex) {
                throw new AssertionError(ex);
            }
        });
        String root = TabWorkflowSortedSelectionTest.tmp.getRoot().getAbsolutePath();
        Files.writeString(output, Files.readString(output).replace(root + "/", "/data/"));
    }

    @Test
    public void exportWorkflows() throws Exception {
        var build = BuiltInWorkflowSettingsTest.class.getDeclaredMethod("tabs");
        build.setAccessible(true);
        var tabs = (JTabbedPane) build.invoke(null);
        PanelTestSupport.settle(() ->
            assertEquals(74, WorkflowExporter.exportAllWorkflowsFromGui(OUT.resolve("workflows"), tabs)));
        // Replay linked controls across the tabs through the same loader as the desktop.
        var source = new PropsFile(OUT.resolve("workflows/LFQ-MBR.workflow"), "LFQ-MBR");
        source.load();
        var settings = new HashMap<String, String>();
        source.forEach((key, value) -> settings.put(key.toString(), value.toString()));
        PanelTestSupport.settle(() -> FragpipeCacheUtils.tabsLoad(settings, tabs));
        var edits = new java.util.Properties();
        try (var input = Files.newBufferedReader(Path.of("edits.properties"))) {
            edits.load(input);
        }
        edits.forEach((key, value) -> settings.put(key.toString(), value.toString()));
        PanelTestSupport.settle(() -> FragpipeCacheUtils.tabsLoad(settings, tabs));
        PanelTestSupport.settle(() -> {
            var properties = FragpipeCacheUtils.tabsSave0(tabs, false);
            WorkflowExporter.USER_SPECIFIC_KEYS.forEach(properties::remove);
            try {
                TabWorkflow.saveWorkflow(OUT.resolve("edited.workflow"), settings.get("workflow.description"), properties);
            } catch (Exception ex) {
                throw new AssertionError(ex);
            }
            var panel = PanelTestSupport.descendants(tabs).stream().filter(TmtiPanel.class::isInstance)
                .map(TmtiPanel.class::cast).findFirst().orElseThrow();
            var table = PanelTestSupport.descendants(panel).stream().filter(TmtAnnotationTable.class::isInstance)
                .map(TmtAnnotationTable.class::cast).findFirst().orElseThrow();
            table.fetchModel().dataClear();
            table.fetchModel().dataAdd(new TmtAnnotationTable.ExpNameToAnnotationFile("Plex1", List.of(), ""));
            panel.actionEditCreate(new ActionEvent(panel, 0, "0"));
        });
    }
}
