import { Button, Dialog, Heading, Input, Label, TextField } from "react-aria-components";
import { PROFILE_COLORS, PROFILE_ICONS } from "../icons";

interface Props {
  name: string;
  color: string;
  icon: string;
  onNameChange: (value: string) => void;
  onColorChange: (value: string) => void;
  onIconChange: (value: string) => void;
}

export function ProfileCustomizeDialog({ name, color, icon, onNameChange, onColorChange, onIconChange }: Props) {
  return (
    <Dialog className="dialog customize-dialog" style={{ padding: 0, border: 0, background: "transparent", boxShadow: "none" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "16px" }}>
        <Heading slot="title" style={{ fontSize: "14px", fontWeight: 600 }}>Customize Connection</Heading>
      </div>
      <TextField value={name} onChange={onNameChange}>
        <Label className="picker-label">Connection Name</Label>
        <Input placeholder="My Server" autoCapitalize="none" spellCheck={false} style={{ marginBottom: "16px" }} />
      </TextField>
      <span className="picker-label">Color</span>
      <div className="color-swatch-list" style={{ marginBottom: "16px" }}>
        {PROFILE_COLORS.map((option) => <Button key={option.value} aria-label={option.name} className={`color-swatch-btn ${color === option.value ? "active" : ""}`} style={{ backgroundColor: option.value }} onPress={() => onColorChange(option.value)} />)}
      </div>
      <span className="picker-label">Icon</span>
      <div className="icon-picker-list">
        {PROFILE_ICONS.map((option) => {
          const Icon = option.component;
          return <Button key={option.name} className={`icon-picker-btn ${icon === option.name ? "active" : ""}`} onPress={() => onIconChange(option.name)}><Icon size={14} /><span>{option.label}</span></Button>;
        })}
      </div>
    </Dialog>
  );
}
