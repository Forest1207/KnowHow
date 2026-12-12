import {
  ArrowUp, ArrowUpRight, ChevronDown, ChevronLeft, ChevronRight, ChevronUp,
  createElement, Download, FileText, Library, Maximize, MessageCircle, Minimize,
  Minus, MoveHorizontal, PanelLeft, Plus, Scan, SquarePen, X
} from 'lucide';

// The PDF toolbar is native DOM. React panels use the same Lucide icon nodes.
export const readerIcons = {
  navigation: PanelLeft, ask: MessageCircle, focus: Maximize, collapse: Minimize, note: SquarePen,
  up: ChevronUp, down: ChevronDown, left: ChevronLeft, right: ChevronRight,
  send: ArrowUp, jump: ArrowUpRight, download: Download, minus: Minus, plus: Plus,
  width: MoveHorizontal, page: Scan, library: Library, file: FileText, close: X
};

export function readerIcon(name) {
  return createElement(readerIcons[name], {class:'reader-symbol', 'aria-hidden':'true'});
}
