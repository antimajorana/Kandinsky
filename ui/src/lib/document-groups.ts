import { getDock } from "./dock-instance";
import { pick, type PickItem } from "./palette.svelte";
import { toast } from "./state.svelte";
import { errText } from "./text";

/** Use Dockview's own tab groups so restoring a saved layout restores its groups too. */
export function chooseTabGroup(panelId: string): void {
  const dock = getDock(), panel = dock?.getPanel(panelId);
  if (!dock || !panel) return;
  const groupId = panel.group.id;
  const current = dock.getTabGroupForPanel({ panelId, groupId });
  const groups = dock.getTabGroups({ groupId });
  const items: PickItem[] = groups.filter(g => g !== current).map(g => ({
    title: g.label, section: "Add to group", value: g.id, icon: "folder", detail: String(g.size),
  }));
  if (current) {
    items.push({ title: "Remove tab from group", value: ":leave", icon: "arrow-left" },
      { title: "Rename group…", value: ":rename", icon: "edit" },
      { title: "Ungroup tabs", value: ":dissolve", icon: "rows" });
  }
  const clean = (s: string) => s.trim().replace(/\s+/g, " ").slice(0, 60);
  const available = (s: string) => !!clean(s) && !dock.getTabGroups({ groupId }).some(g => g.label.toLowerCase() === clean(s).toLowerCase());
  pick({
    placeholder: "Choose a group or name a new one…", icon: "folder", tag: "Tab group", items,
    typed: text => available(text) ? `Create group “${clean(text)}”` : null,
    onpick: (value, typed) => {
      if (dock.getPanel(panelId)?.group.id !== groupId) return;
      try {
        if (!typed && current) {
          if (value === ":leave") return dock.removePanelFromTabGroup({ groupId, panelId });
          if (value === ":dissolve") return dock.dissolveTabGroup({ groupId, tabGroupId: current.id });
          if (value === ":rename") {
            pick({ placeholder: "Group name", tag: "Rename group", items: [], seed: current.label,
              typed: text => available(text) ? `Rename to “${clean(text)}”` : null,
              onpick: name => { if (available(name)) current.setLabel(clean(name)); } });
            return;
          }
        }
        if (typed && !available(value)) return;
        const target = typed ? dock.createTabGroup({ groupId, label: clean(value), color: ["blue", "green", "orange", "purple"][groups.length % 4] })
          : dock.getTabGroups({ groupId }).find(g => g.id === value);
        if (!target) return;
        target.expand();
        dock.addPanelToTabGroup({ groupId, tabGroupId: target.id, panelId });
        panel.api.setActive();
      } catch (e) { toast("Could not change tab group", errText(e), "error"); }
    },
  });
}
