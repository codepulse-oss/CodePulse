import {
  AlertTriangle,
  Bug,
  Check,
  Code2,
  Download,
  Eye,
  FileText,
  Flame,
  FolderTree,
  GitPullRequest,
  Network,
  Play,
  Search,
  Settings,
  Shield,
  ShieldCheck,
  Sparkles,
  Terminal,
  TrendingUp,
  Undo2,
  X,
  type IconNode
} from 'lucide';

const ICONS: Record<string, IconNode> = {
  shield: Shield,
  'shield-check': ShieldCheck,
  pr: GitPullRequest,
  search: Search,
  terminal: Terminal,
  settings: Settings,
  sparkles: Sparkles,
  warn: AlertTriangle,
  flame: Flame,
  bug: Bug,
  tree: FolderTree,
  network: Network,
  trends: TrendingUp,
  file: FileText,
  check: Check,
  x: X,
  undo: Undo2,
  download: Download,
  code: Code2,
  play: Play,
  eye: Eye
};

function attrsToString(attrs: Record<string, string | number | undefined>): string {
  return Object.entries(attrs)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => `${k}="${String(v).replace(/"/g, '&quot;')}"`)
    .join(' ');
}

/**
 * Render an inline crisp SVG string directly from bundled `lucide` (ISC) icon definitions.
 */
export function iconSvg(name: keyof typeof ICONS | string, size = 14, className = ''): string {
  const node = ICONS[name] ?? Shield;
  const children = node
    .map(([tag, attrs]) => `<${tag} ${attrsToString(attrs)}></${tag}>`)
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide-ico ${className}" aria-hidden="true">${children}</svg>`;
}
