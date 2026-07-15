import type { HTMLAttributes, ReactNode } from "react";
import { useDraggable, useDroppable } from "@dnd-kit/core";

export function SidebarDndItem({ itemId, className, children, ...props }: HTMLAttributes<HTMLDivElement> & { itemId: string; children: ReactNode }) {
  const draggable = useDraggable({ id: itemId });
  const droppable = useDroppable({ id: itemId });
  return <div ref={(node) => { draggable.setNodeRef(node); droppable.setNodeRef(node); }} className={className} {...draggable.attributes} {...draggable.listeners} {...props}>{children}</div>;
}

export function SidebarDropZone({ dropId, children, ...props }: HTMLAttributes<HTMLDivElement> & { dropId: string; children: ReactNode }) {
  const { setNodeRef } = useDroppable({ id: dropId });
  return <div ref={setNodeRef} {...props}>{children}</div>;
}
