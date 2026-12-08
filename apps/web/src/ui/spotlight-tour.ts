import { driver, type Driver } from 'driver.js';
import { playSoundFx } from './sound-fx';
import { escapeHtml, state } from './types';

interface TourStepDef {
  selector: string;
  title: Record<string, string>;
  body: Record<string, string>;
}

const TOUR_STEPS: TourStepDef[] = [
  {
    selector: '#connectMenuBtn',
    title: {
      en: '1. Connect Any Repo or Forge',
      ar: '1. Ø±Ø¨Ø· Ø£ÙŠ Ù…Ø³ØªÙˆØ¯Ø¹ Ø£Ùˆ Ù…Ù†ØµØ© Git',
      es: '1. Conecta Cualquier Repo o Forge',
      fr: '1. Connecter un DÃ©pÃ´t ou une Forge',
      de: '1. Repository oder Git-Forge verbinden',
      zh: '1. è¿žæŽ¥ä»»æ„ä»“åº“æˆ–æ‰˜ç®¡å¹³å°',
      ja: '1. ä»»æ„ã®ãƒªãƒã‚¸ãƒˆãƒªãƒ»Forgeã‚’æŽ¥ç¶š',
      pt: '1. Conecte Qualquer Repo ou Forge',
      ko: '1. ì €ìž¥ì†Œ ë° Git í¬ì§€ ì—°ê²°'
    },
    body: {
      en: 'Open local folders, GitHub repos, GitLab, Bitbucket, Azure DevOps, Gitea/Forgejo, public URLs, or saved reports from one button.',
      ar: 'Ø§ÙØªØ­ Ø§Ù„Ù…Ø¬Ù„Ø¯Ø§Øª Ø§Ù„Ù…Ø­Ù„ÙŠØ© Ø£Ùˆ Ù…Ø³ØªÙˆØ¯Ø¹Ø§Øª GitHub ÙˆGitLab ÙˆBitbucket ÙˆAzure DevOps ÙˆGitea ÙˆØ§Ù„Ø±ÙˆØ§Ø¨Ø· Ø§Ù„Ø¹Ø§Ù…Ø© Ù…Ù† Ø²Ø± ÙˆØ§Ø­Ø¯.',
      es: 'Abre carpetas locales, repos de GitHub, GitLab, Bitbucket, Azure DevOps, Gitea o URLs pÃºblicas.',
      fr: 'Ouvrez dossiers locaux, dÃ©pÃ´ts GitHub, GitLab, Bitbucket, Azure DevOps, Gitea ou URL publiques.',
      de: 'Ã–ffnen Sie lokale Ordner, GitHub-, GitLab-, Bitbucket-, Azure DevOps-, Gitea-Repos oder Ã¶ffentliche URLs.',
      zh: 'ä¸€é”®æ‰“å¼€æœ¬åœ°æ–‡ä»¶å¤¹æˆ–è¿žæŽ¥ GitHubã€GitLabã€Bitbucketã€Azure DevOpsã€Gitea åŠå…¬å¼€ URLã€‚',
      ja: 'ãƒ­ãƒ¼ã‚«ãƒ«ãƒ•ã‚©ãƒ«ãƒ€ã€GitHubã€GitLabã€Bitbucketã€Azure DevOpsã€Giteaã€å…¬é–‹URLã‚’ãƒ¯ãƒ³ã‚¯ãƒªãƒƒã‚¯ã§æŽ¥ç¶šã—ã¾ã™ã€‚',
      pt: 'Abra pastas locais ou conecte GitHub, GitLab, Bitbucket, Azure DevOps, Gitea e URLs pÃºblicas.',
      ko: 'ë¡œì»¬ í´ë”ì™€ GitHub, GitLab, Bitbucket, Azure DevOps, Gitea ë° ê³µê°œ URLì„ í•œ ë²ˆì— ì—°ê²°í•˜ì„¸ìš”.'
    }
  },
  {
    selector: '#mainTabs',
    title: {
      en: '2. 8 Workbench Views (Ctrl+1..8)',
      ar: '2. 8 Ù…Ø³Ø§Ø­Ø§Øª Ø¹Ù…Ù„ Ù…ØªØ®ØµØµØ© (Ctrl+1..8)',
      es: '2. 8 Vistas de Trabajo (Ctrl+1..8)',
      fr: '2. 8 Vues de Travail (Ctrl+1..8)',
      de: '2. 8 Arbeitsansichten (Ctrl+1..8)',
      zh: '2. 8 ä¸ªä¸“ä¸šå·¥ä½œå°è§†å›¾ (Ctrl+1..8)',
      ja: '2. 8ã¤ã®å°‚é–€ãƒ“ãƒ¥ãƒ¼ (Ctrl+1..8)',
      pt: '2. 8 VisÃµes de Trabalho (Ctrl+1..8)',
      ko: '2. 8ê°œ ì›Œí¬ë²¤ì¹˜ ë·° (Ctrl+1..8)'
    },
    body: {
      en: 'Switch seamlessly between Findings, Blast Radius AST Graph, Main Audit & PageRank, Trends/SBOM, SEO/GEO/Vitals, Docs, Rules & MCP.',
      ar: 'ØªÙ†Ù‚Ù‘Ù„ ÙÙˆØ±Ø§Ù‹ Ø¨ÙŠÙ† Ø§Ù„Ù†ØªØ§Ø¦Ø¬ØŒ Ø±Ø³Ù… Ù†Ø·Ø§Ù‚ Ø§Ù„ØªØ£Ø«ÙŠØ± ASTØŒ ØªØ¯Ù‚ÙŠÙ‚ Ø§Ù„ÙØ±Ø¹ Ø§Ù„Ø±Ø¦ÙŠØ³ÙŠØŒ Ø§Ù„Ø§ØªØ¬Ø§Ù‡Ø§Øª ÙˆSBOMØŒ ÙˆSEO/VitalsØŒ ÙˆØ§Ù„ØªÙˆØ«ÙŠÙ‚ØŒ ÙˆMCP.',
      es: 'Cambia entre Hallazgos, Grafo Blast Radius, AuditorÃ­a Main, Tendencias/SBOM, SEO/Vitals, Docs, Reglas y MCP.',
      fr: 'Naviguez entre RÃ©sultats, Graphe AST, Audit Main, Tendances/SBOM, SEO/Vitals, Docs, RÃ¨gles et MCP.',
      de: 'Wechseln Sie nahtlos zwischen Befunden, AST-Graph, Main-Audit, Trends/SBOM, SEO/Vitals, Docs, Regeln & MCP.',
      zh: 'åœ¨æ¼æ´žå‘çŽ°ã€ASTå½±å“å›¾ã€ä¸»åˆ†æ”¯å®¡è®¡ã€è¶‹åŠ¿/SBOMã€SEO/Vitalsã€æ–‡æ¡£ã€è§„åˆ™ä¸Ž MCP ä¹‹é—´å¿«é€Ÿåˆ‡æ¢ã€‚',
      ja: 'æ¤œå‡ºçµæžœã€ASTã‚°ãƒ©ãƒ•ã€Mainç›£æŸ»ã€ãƒˆãƒ¬ãƒ³ãƒ‰/SBOMã€SEO/Vitalsã€ãƒ‰ã‚­ãƒ¥ãƒ¡ãƒ³ãƒˆã€ãƒ«ãƒ¼ãƒ«ã€MCP ã‚’çž¬æ™‚ã«åˆ‡ã‚Šæ›¿ãˆã‚‰ã‚Œã¾ã™ã€‚',
      pt: 'Alterne entre Achados, Grafo AST, Auditoria Main, TendÃªncias/SBOM, SEO/Vitals, Docs, Regras e MCP.',
      ko: 'íƒì§€ ê²°ê³¼, AST ê·¸ëž˜í”„, ë©”ì¸ ê°ì‚¬, íŠ¸ë Œë“œ/SBOM, SEO/Vitals, ë¬¸ì„œ, ê·œì¹™ ë° MCP ê°„ì„ ë¹ ë¥´ê²Œ ì „í™˜í•©ë‹ˆë‹¤.'
    }
  },
  {
    selector: '#aiStatusPill',
    title: {
      en: '3. 1-Click Active AI Profile Switcher',
      ar: '3. Ù…Ø¨Ø¯Ù‘Ù„ Ù…Ù„Ù Ø§Ù„Ø°ÙƒØ§Ø¡ Ø§Ù„Ø§ØµØ·Ù†Ø§Ø¹ÙŠ Ø¨Ù†Ù‚Ø±Ø© ÙˆØ§Ø­Ø¯Ø©',
      es: '3. Selector RÃ¡pido de Perfil de IA',
      fr: '3. SÃ©lecteur Rapide de Profil IA',
      de: '3. 1-Klick KI-Profil-Umschalter',
      zh: '3. ä¸€é”®åˆ‡æ¢ AI é…ç½®æ¡£æ¡ˆ',
      ja: '3. ãƒ¯ãƒ³ã‚¯ãƒªãƒƒã‚¯ AI ãƒ—ãƒ­ãƒ•ã‚¡ã‚¤ãƒ«åˆ‡æ›¿',
      pt: '3. Seletor RÃ¡pido de Perfil de IA',
      ko: '3. ì›í´ë¦­ AI í”„ë¡œí•„ ì „í™˜ê¸°'
    },
    body: {
      en: 'Switch instantaneously between free keyless Pollinations, BYOK Gemini/OpenAI/Claude profiles, or local Ollama without leaving your workflow.',
      ar: 'Ø¨Ø¯Ù‘Ù„ ÙÙˆØ±Ø§Ù‹ Ø¨ÙŠÙ† Pollinations Ø§Ù„Ù…Ø¬Ø§Ù†ÙŠ Ø¯ÙˆÙ† Ù…ÙØªØ§Ø­ Ø£Ùˆ Ù…ÙØ§ØªÙŠØ­ Gemini/OpenAI/Claude Ø§Ù„Ø®Ø§ØµØ© Ø¨Ùƒ Ø£Ùˆ Ollama Ø§Ù„Ù…Ø­Ù„ÙŠ.',
      es: 'Cambia al instante entre Pollinations gratis sin clave, perfiles BYOK o Ollama local.',
      fr: 'Passez instantanÃ©ment de Pollinations gratuit sans clÃ© aux profils BYOK ou Ã  Ollama local.',
      de: 'Wechseln Sie sofort zwischen kostenlosem Pollinations, BYOK-Profilen oder lokalem Ollama.',
      zh: 'æ— éœ€ç¦»å¼€å½“å‰è§†å›¾å³å¯åœ¨å…è´¹ Pollinationsã€BYOK å¯†é’¥æˆ–æœ¬åœ° Ollama é—´ç§’çº§åˆ‡æ¢ã€‚',
      ja: 'ç„¡æ–™ Pollinationsã€BYOK ãƒ—ãƒ­ãƒ•ã‚¡ã‚¤ãƒ«ã€ãƒ­ãƒ¼ã‚«ãƒ« Ollama ã‚’ä½œæ¥­ã‚’æ­¢ã‚ãšã«å³åº§ã«åˆ‡ã‚Šæ›¿ãˆã‚‰ã‚Œã¾ã™ã€‚',
      pt: 'Alterne instantaneamente entre Pollinations gratuito, perfis BYOK ou Ollama local.',
      ko: 'ë¬´ë£Œ Pollinations, BYOK í”„ë¡œí•„, ë¡œì»¬ Ollama ê°„ì„ ì¦‰ì‹œ ì „í™˜í•˜ì„¸ìš”.'
    }
  },
  {
    selector: '.workspace-context-actions',
    title: {
      en: '4. Audit Launch & Scan Options',
      ar: '4. ØªØ´ØºÙŠÙ„ Ø§Ù„ÙØ­Øµ ÙˆØ®ÙŠØ§Ø±Ø§Øª Ø§Ù„ØªØ¯Ù‚ÙŠÙ‚',
      es: '4. Lanzar AuditorÃ­a y Opciones',
      fr: '4. Lancer Audit & Options',
      de: '4. Audit starten & Scan-Optionen',
      zh: '4. å¯åŠ¨å…¨è°±å®¡è®¡ä¸Žæ‰«æé…ç½®',
      ja: '4. ç›£æŸ»ã®èµ·å‹•ã¨ã‚¹ã‚­ãƒ£ãƒ³è¨­å®š',
      pt: '4. Iniciar Auditoria e OpÃ§Ãµes',
      ko: '4. ê°ì‚¬ ì‹¤í–‰ ë° ìŠ¤ìº” ì˜µì…˜'
    },
    body: {
      en: 'Start a Full Spectrum Audit, Review Local changes, scan any Live Website URL, or open Scan Options for PR, Test Suite & Exhaustive depth.',
      ar: 'Ø§Ø¨Ø¯Ø£ Ø§Ù„ØªØ¯Ù‚ÙŠÙ‚ Ø§Ù„Ø´Ø§Ù…Ù„ Ø£Ùˆ Ø±Ø§Ø¬Ø¹ ØªØºÙŠÙŠØ±Ø§ØªÙƒ Ø§Ù„Ù…Ø­Ù„ÙŠØ© Ø£Ùˆ Ø§ÙØ­Øµ Ù…ÙˆÙ‚Ø¹Ø§Ù‹ Ø­ÙŠØ§Ù‹ Ø£Ùˆ Ø®ØµØµ Ø§Ù„Ø¹Ù…Ù‚ ÙˆÙ†ÙˆØ¹ Ø§Ù„ÙØ­Øµ Ù…Ù† Ø®ÙŠØ§Ø±Ø§Øª Ø§Ù„Ù…Ø³Ø­.',
      es: 'Lanza AuditorÃ­a Completa, revisa cambios locales, escanea URLs en vivo o ajusta profundidad.',
      fr: 'Lancez un Audit Complet, rÃ©visez vos modifications locales, scannez un site en direct ou configurez le mode.',
      de: 'Starten Sie Vollaudits, lokale Reviews, Live-URL-Scans oder Ã¶ffnen Sie detaillierte Scan-Optionen.',
      zh: 'è¿è¡Œå…¨è°±æ·±åº¦å®¡è®¡ã€æœ¬åœ°ä»£ç è¯„å®¡ã€å®žæ—¶ç½‘ç«™ SEO/Vitals æ‰«æï¼Œæˆ–å±•å¼€é«˜çº§æ‰«æé…ç½®ã€‚',
      ja: 'å…¨ã‚¹ãƒšã‚¯ãƒˆãƒ©ãƒ ç›£æŸ»ã€ãƒ­ãƒ¼ã‚«ãƒ«å·®åˆ†ãƒ¬ãƒ“ãƒ¥ãƒ¼ã€å…¬é–‹Webã‚¹ã‚­ãƒ£ãƒ³ã€ãƒ†ã‚¹ãƒˆã‚¹ã‚¤ãƒ¼ãƒˆç›£æŸ»ã‚’å®Ÿè¡Œã§ãã¾ã™ã€‚',
      pt: 'Inicie Auditoria Completa, revise alteraÃ§Ãµes locais, escaneie URLs ou ajuste opÃ§Ãµes.',
      ko: 'ì „ì²´ ìŠ¤íŽ™íŠ¸ëŸ¼ ê°ì‚¬, ë¡œì»¬ ë³€ê²½ ë¦¬ë·°, ë¼ì´ë¸Œ URL ìŠ¤ìº” ë˜ëŠ” ê³ ê¸‰ ìŠ¤ìº” ì˜µì…˜ì„ ì—¬ì„¸ìš”.'
    }
  },
  {
    selector: '#estimateStrip',
    title: {
      en: '5. Pre-Flight Token & AST Budget Guard',
      ar: '5. Ø­Ø§Ø±Ø³ ØªÙ‚Ø¯ÙŠØ± Ø§Ù„Ø±Ù…ÙˆØ² ÙˆØ§Ù„ØªÙƒÙ„ÙØ© Ù‚Ø¨Ù„ Ø§Ù„Ø¨Ø¯Ø¡',
      es: '5. EstimaciÃ³n Previa de Tokens y Costo',
      fr: '5. Garde BudgÃ©taire Tokens PrÃ©-Vol',
      de: '5. Pre-Flight Token- & Kostenkontrolle',
      zh: '5. æ‰«æå‰ Token ä¸Žæˆæœ¬é¢„ç®—å®ˆå«',
      ja: '5. å®Ÿè¡Œå‰ãƒˆãƒ¼ã‚¯ãƒ³ï¼†ã‚³ã‚¹ãƒˆè¦‹ç©ã‚‚ã‚Š',
      pt: '5. Estimativa PrÃ©via de Tokens e Custo',
      ko: '5. ì‚¬ì „ í† í° ë° ë¹„ìš© ì˜ˆì¸¡ ê°€ë“œ'
    },
    body: {
      en: 'See exact file counts and estimated AI tokens before launching any job, plus 1-click PR Sync.',
      ar: 'Ø§Ø·Ù‘Ù„Ø¹ Ø¹Ù„Ù‰ Ø¹Ø¯Ø¯ Ø§Ù„Ù…Ù„ÙØ§Øª ÙˆØªÙ‚Ø¯ÙŠØ± Ø§Ù„ØªÙˆÙƒÙ† Ù‚Ø¨Ù„ Ø¥Ù†ÙØ§Ù‚ Ø£ÙŠ Ø±ØµÙŠØ¯ØŒ Ù…Ø¹ Ù…Ø²Ø§Ù…Ù†Ø© Ø·Ù„Ø¨Ø§Øª Ø§Ù„Ø¯Ù…Ø¬ Ø¨Ø¶ØºØ·Ø© Ø²Ø±.',
      es: 'Visualiza archivos y tokens estimados antes de gastar presupuesto, mÃ¡s sincronizaciÃ³n PR.',
      fr: 'Consultez les fichiers et jetons estimÃ©s avant exÃ©cution, plus la synchronisation PR en 1 clic.',
      de: 'PrÃ¼fen Sie Dateianzahl und geschÃ¤tzte Tokens vorab und synchronisieren Sie offene PRs mit 1 Klick.',
      zh: 'è¿è¡Œå‰ç²¾å‡†é¢„è§ˆæ–‡ä»¶æ•°ä¸Ž Token æ¶ˆè€—ä¼°ç®—ï¼Œå¹¶æ”¯æŒä¸€é”®åŒæ­¥å¾…å®¡ PRã€‚',
      ja: 'å®Ÿè¡Œå‰ã«ãƒ•ã‚¡ã‚¤ãƒ«æ•°ã¨æŽ¨å®šãƒˆãƒ¼ã‚¯ãƒ³ã‚’ç¢ºèªã§ãã€ãƒ¯ãƒ³ã‚¯ãƒªãƒƒã‚¯ã§PRåŒæœŸã‚‚å¯èƒ½ã§ã™ã€‚',
      pt: 'Veja arquivos e tokens estimados antes de executar, alÃ©m de sincronizaÃ§Ã£o de PRs.',
      ko: 'ì‹¤í–‰ ì „ íŒŒì¼ ìˆ˜ì™€ ì˜ˆìƒ í† í°ì„ í™•ì¸í•˜ê³  ì›í´ë¦­ PR ë™ê¸°í™”ë¥¼ ìˆ˜í–‰í•©ë‹ˆë‹¤.'
    }
  },
  {
    selector: '#cmdPaletteBtn',
    title: {
      en: '6. Instant Command Palette (Ctrl+K)',
      ar: '6. Ù„ÙˆØ­Ø© Ø§Ù„Ø£ÙˆØ§Ù…Ø± Ø§Ù„Ø³Ø±ÙŠØ¹Ø© (Ctrl+K)',
      es: '6. Paleta de Comandos (Ctrl+K)',
      fr: '6. Palette de Commandes (Ctrl+K)',
      de: '6. Befehlspalette (Ctrl+K)',
      zh: '6. å¿«æ·å‘½ä»¤é¢æ¿ (Ctrl+K)',
      ja: '6. ã‚³ãƒžãƒ³ãƒ‰ãƒ‘ãƒ¬ãƒƒãƒˆ (Ctrl+K)',
      pt: '6. Paleta de Comandos (Ctrl+K)',
      ko: '6. ëª…ë ¹ íŒ”ë ˆíŠ¸ (Ctrl+K)'
    },
    body: {
      en: 'Jump to any tab, scan action, export format, or setting in milliseconds from your keyboard.',
      ar: 'Ø§Ù†ØªÙ‚Ù„ Ù„Ø£ÙŠ ØªØ¨ÙˆÙŠØ¨ Ø£Ùˆ ÙØ­Øµ Ø£Ùˆ ØªØµØ¯ÙŠØ± Ø£Ùˆ Ø¥Ø¹Ø¯Ø§Ø¯ Ø®Ù„Ø§Ù„ Ø£Ø¬Ø²Ø§Ø¡ Ù…Ù† Ø§Ù„Ø«Ø§Ù†ÙŠØ© Ø¨Ø§Ø³ØªØ®Ø¯Ø§Ù… Ù„ÙˆØ­Ø© Ø§Ù„Ù…ÙØ§ØªÙŠØ­.',
      es: 'Accede a cualquier pestaÃ±a, escaneo, exportaciÃ³n o ajuste en milisegundos.',
      fr: 'AccÃ©dez Ã  tout onglet, scan, export ou paramÃ¨tre en quelques millisecondes.',
      de: 'Wechseln Sie per Tastatur in Millisekunden zu jedem Tab, Scan, Export oder jeder Einstellung.',
      zh: 'é€šè¿‡é”®ç›˜çž¬é—´è§¦å‘ä»»ä½•è§†å›¾ã€æ‰«æåŠ¨ä½œã€æŠ¥å‘Šå¯¼å‡ºæˆ–ç³»ç»Ÿè®¾ç½®ã€‚',
      ja: 'ã‚­ãƒ¼ãƒœãƒ¼ãƒ‰ã‹ã‚‰ä»»æ„ã®ã‚¿ãƒ–ãƒ»ã‚¹ã‚­ãƒ£ãƒ³ãƒ»ã‚¨ã‚¯ã‚¹ãƒãƒ¼ãƒˆãƒ»è¨­å®šã¸çž¬æ™‚ã«ã‚¸ãƒ£ãƒ³ãƒ—ã§ãã¾ã™ã€‚',
      pt: 'Acesse qualquer aba, scan, exportaÃ§Ã£o ou configuraÃ§Ã£o em milissegundos.',
      ko: 'í‚¤ë³´ë“œë¡œ ëª¨ë“  íƒ­, ìŠ¤ìº”, ë‚´ë³´ë‚´ê¸° ë˜ëŠ” ì„¤ì •ìœ¼ë¡œ ì¦‰ì‹œ ì´ë™í•˜ì„¸ìš”.'
    }
  },
  {
    selector: '#aiDrawerToggleBtn',
    title: {
      en: '7. AI Assistant Drawer (Ctrl+L)',
      ar: '7. Ø¯Ø±Ø¬ Ø§Ù„Ù…Ø³Ø§Ø¹Ø¯ Ø§Ù„Ø°ÙƒÙŠ ÙˆØ§Ù„Ø£ÙˆØ§Ù…Ø± Ø§Ù„Ø·Ø¨ÙŠØ¹ÙŠØ© (Ctrl+L)',
      es: '7. Panel Asistente de IA (Ctrl+L)',
      fr: '7. Tiroir Assistant IA (Ctrl+L)',
      de: '7. KI-Assistenten-Drawer (Ctrl+L)',
      zh: '7. AI åŠ©æ‰‹ä¾§è¾¹æŠ½å±‰ (Ctrl+L)',
      ja: '7. AI ã‚¢ã‚·ã‚¹ã‚¿ãƒ³ãƒˆãƒ‰ãƒ­ãƒ¯ãƒ¼ (Ctrl+L)',
      pt: '7. Gaveta do Assistente de IA (Ctrl+L)',
      ko: '7. AI ì–´ì‹œìŠ¤í„´íŠ¸ ì„œëž (Ctrl+L)'
    },
    body: {
      en: 'Ask natural-language security/architecture questions using @file, @diff, or @graph mentions.',
      ar: 'Ø§Ø³Ø£Ù„ Ø£Ùˆ ÙˆØ¬Ù‘Ù‡ Ø£ÙˆØ§Ù…Ø± Ø¨Ø§Ù„Ù„ØºØ© Ø§Ù„Ø·Ø¨ÙŠØ¹ÙŠØ© Ù…Ø¹ Ø¥Ø´Ø§Ø±Ø§Øª @file Ùˆ@diff Ùˆ@graph Ù„ØªØ­Ù„ÙŠÙ„ Ø§Ù„Ø³ÙŠØ§Ù‚ ÙÙˆØ±Ø§Ù‹.',
      es: 'Haz preguntas en lenguaje natural usando @file, @diff o @graph.',
      fr: 'Posez des questions en langage naturel avec @file, @diff ou @graph.',
      de: 'Stellen Sie Fragen in natÃ¼rlicher Sprache mit @file, @diff oder @graph.',
      zh: 'æ”¯æŒä½¿ç”¨ @fileã€@diffã€@graph ä¸Šä¸‹æ–‡æ ‡ç­¾ä¸Žå†…ç½®è‡ªç„¶è¯­è¨€åŠ©æ‰‹å¯¹è¯ã€‚',
      ja: '@fileãƒ»@diffãƒ»@graph ã‚’ä½¿ã£ã¦è‡ªç„¶è¨€èªžã§ã‚»ã‚­ãƒ¥ãƒªãƒ†ã‚£ã‚„è¨­è¨ˆã®è³ªå•ãŒã§ãã¾ã™ã€‚',
      pt: 'FaÃ§a perguntas em linguagem natural usando @file, @diff ou @graph.',
      ko: '@file, @diff, @graph ë©˜ì…˜ìœ¼ë¡œ ìžì—°ì–´ ë³´ì•ˆ/ì•„í‚¤í…ì²˜ ì§ˆë¬¸ì„ ìž…ë ¥í•˜ì„¸ìš”.'
    }
  },
  {
    selector: '#settingsBtn',
    title: {
      en: '8. Settings Studio, Sound FX & Marketplaces',
      ar: '8. Ø§Ø³ØªÙˆØ¯ÙŠÙˆ Ø§Ù„Ø¥Ø¹Ø¯Ø§Ø¯Ø§Øª ÙˆØ§Ù„Ù…Ø¤Ø«Ø±Ø§Øª Ø§Ù„ØµÙˆØªÙŠØ© ÙˆØ§Ù„Ù…Ù†ØµØ§Øª',
      es: '8. Ajustes, Sonidos FX y Marketplaces',
      fr: '8. Studio ParamÃ¨tres, Sons FX & Marketplaces',
      de: '8. Einstellungs-Studio, Sound-FX & Marketplaces',
      zh: '8. è®¾ç½®ä¸­å¿ƒã€éŸ³æ•ˆå·¥ä½œå®¤ä¸Žåˆ†å‘å¸‚åœº',
      ja: '8. è¨­å®šã‚¹ã‚¿ã‚¸ã‚ªãƒ»Sound FXãƒ»é…å¸ƒãƒãƒ–',
      pt: '8. ConfiguraÃ§Ãµes, Sons FX e Marketplaces',
      ko: '8. ì„¤ì • ìŠ¤íŠœë””ì˜¤, ì‚¬ìš´ë“œ FX ë° ë°°í¬ í—ˆë¸Œ'
    },
    body: {
      en: 'Customize 20 themes, live zoom & diff reading comfort, expressive notifications & desktop popups, 6 Git Forges & Hybrid AI routing.',
      ar: 'Ø®ØµÙ‘Øµ 20 Ø³Ù…Ø©ØŒ Ø­Ø¬Ù… Ø§Ù„Ø®Ø· ÙˆØªÙƒØ¨ÙŠØ± Ø§Ù„ÙˆØ§Ø¬Ù‡Ø©ØŒ Ø§Ù„ØªÙ†Ø¨ÙŠÙ‡Ø§Øª Ø§Ù„ØµÙˆØªÙŠØ© ÙˆØ§Ù„Ù…Ù†Ø¨Ø«Ù‚Ø©ØŒ ÙˆØªÙˆØ¬ÙŠÙ‡ Ù…Ø±Ø§Ø­Ù„ Ø§Ù„Ø°ÙƒØ§Ø¡ Ø§Ù„Ø§ØµØ·Ù†Ø§Ø¹ÙŠ ÙˆÙ…Ù†ØµØ§Øª Git Ø§Ù„Ø³Øª.',
      es: 'Personaliza 20 temas, zoom de lectura, alertas sonoras y emergentes, 6 forges Git y enrutamiento hÃ­brido.',
      fr: 'Personnalisez 20 thÃ¨mes, zoom/confort, alertes audio et bureau, 6 forges Git et routage IA par Ã©tape.',
      de: 'Passen Sie 20 Themes, Lese-Zoom, Audio- & Desktop-Benachrichtigungen, 6 Git-Forges und Hybrid-Routing an.',
      zh: 'è‡ªå®šä¹‰ 20 ç§ä¸»é¢˜ã€é˜…è¯»ç¼©æ”¾ä¸Ž Diff æŽ’ç‰ˆã€é€šçŸ¥éŸ³æ•ˆä¸Žæ¡Œé¢å¼¹çª—ã€6 å¤§ Git å¹³å°å¯†é’¥åŠåˆ†é˜¶æ®µæ¨¡åž‹è·¯ç”±ã€‚',
      ja: '20ç¨®ã®ãƒ†ãƒ¼ãƒžã€æ‹¡å¤§/å·®åˆ†å¿«é©è¨­å®šã€é€šçŸ¥ã‚µã‚¦ãƒ³ãƒ‰ãƒ»ãƒ‡ã‚¹ã‚¯ãƒˆãƒƒãƒ—é€šçŸ¥ã€6ã¤ã®Git Forgeè¨­å®šã€ãƒã‚¤ãƒ–ãƒªãƒƒãƒ‰AIãƒ«ãƒ¼ãƒ†ã‚£ãƒ³ã‚°ã‚’ç®¡ç†ã—ã¾ã™ã€‚',
      pt: 'Personalize 20 temas, zoom de leitura, notificaÃ§Ãµes sonoras e popup, 6 forges Git e roteamento por estÃ¡gio.',
      ko: '20ê°€ì§€ í…Œë§ˆ, ê°€ë…ì„± ì¤Œ, ì•Œë¦¼ ì‚¬ìš´ë“œ ë° íŒì—…, 6ê°œ Git í¬ì§€ ë° í•˜ì´ë¸Œë¦¬ë“œ ìŠ¤í…Œì´ì§€ ë¼ìš°íŒ…ì„ êµ¬ì„±í•˜ì„¸ìš”.'
    }
  },
  {
    selector: '#jobList',
    title: {
      en: '9. Concurrent Queue & Live Status',
      ar: '9. Ø·Ø§Ø¨ÙˆØ± Ø§Ù„Ù…Ù‡Ø§Ù… Ø§Ù„Ù…ØªÙˆØ§Ø²ÙŠØ© ÙˆØ§Ù„Ø­Ø§Ù„Ø© Ø§Ù„ÙÙˆØ±ÙŠØ©',
      es: '9. Cola Concurrente y Estado en Vivo',
      fr: '9. File ParallÃ¨le & Statut en Direct',
      de: '9. Parallele Warteschlange & Live-Status',
      zh: '9. å¤šä»“åº“å¹¶å‘é˜Ÿåˆ—ä¸Žå®žæ—¶è¿›åº¦',
      ja: '9. ä¸¦åˆ—ã‚¸ãƒ§ãƒ–ã‚­ãƒ¥ãƒ¼ã¨ãƒ©ã‚¤ãƒ–çŠ¶æ…‹',
      pt: '9. Fila Paralela e Status ao Vivo',
      ko: '9. ë™ì‹œ ìž‘ì—… í ë° ì‹¤ì‹œê°„ ìƒíƒœ'
    },
    body: {
      en: 'Audit multiple repositories in parallel â€” click any completed or errored run card to view findings or expand truncated error details.',
      ar: 'Ø¯Ù‚Ù‘Ù‚ Ø¹Ø¯Ø© Ù…Ø³ØªÙˆØ¯Ø¹Ø§Øª Ø¨Ø§Ù„ØªÙˆØ§Ø²ÙŠ â€” Ø§Ù†Ù‚Ø± Ø¹Ù„Ù‰ Ø£ÙŠ Ø¨Ø·Ø§Ù‚Ø© Ù…Ù‡Ù…Ø© Ù„Ø¹Ø±Ø¶ Ø§Ù„Ù†ØªØ§Ø¦Ø¬ Ø£Ùˆ ØªÙØ§ØµÙŠÙ„ Ø§Ù„Ø£Ø®Ø·Ø§Ø¡ Ø§Ù„ÙƒØ§Ù…Ù„Ø©.',
      es: 'Audita varios repos en paralelo â€” haz clic en cualquier ejecuciÃ³n para ver hallazgos o detalles completos.',
      fr: 'Auditez plusieurs dÃ©pÃ´ts en parallÃ¨le â€” cliquez sur une tÃ¢che pour voir ses dÃ©tails complets.',
      de: 'PrÃ¼fen Sie mehrere Repos parallel und klicken Sie auf jeden Lauf fÃ¼r Ergebnisse oder Fehlerdetails.',
      zh: 'æ”¯æŒå¤šä»“åº“éš”ç¦»å¹¶å‘å®¡è®¡ â€” ç‚¹å‡»ä»»æ„è¿è¡Œå¡ç‰‡å³å¯åˆ‡æ¢è§†å›¾æˆ–å±•å¼€å®Œæ•´é”™è¯¯è¯¦æƒ…ã€‚',
      ja: 'è¤‡æ•°ãƒªãƒã‚¸ãƒˆãƒªã‚’ä¸¦åˆ—ç›£æŸ»ã—ã€ã‚¸ãƒ§ãƒ–ã‚«ãƒ¼ãƒ‰ã‚’ã‚¯ãƒªãƒƒã‚¯ã—ã¦çµæžœã‚„ã‚¨ãƒ©ãƒ¼è©³ç´°ã‚’å³åº§ã«è¡¨ç¤ºã§ãã¾ã™ã€‚',
      pt: 'Audite mÃºltiplos repos em paralelo â€” clique em qualquer execuÃ§Ã£o para ver achados ou detalhes.',
      ko: 'ì—¬ëŸ¬ ì €ìž¥ì†Œë¥¼ ë³‘ë ¬ë¡œ ê°ì‚¬í•˜ê³  ìž‘ì—… ì¹´ë“œë¥¼ í´ë¦­í•´ ê²°ê³¼ë‚˜ ìƒì„¸ ì˜¤ë¥˜ë¥¼ í™•ì¸í•˜ì„¸ìš”.'
    }
  }
];


let activeDriver: Driver | null = null;

function getLoc(map: Record<string, string>): string {
  return map[state.lang] || map.en || '';
}

function getTourUiStrings() {
  const l = state.lang;
  const pick = (m: Record<string, string>, fallback: string) => m[l] || fallback;
  return {
    back: pick(
      { ar: 'السابق', es: 'Atrás', fr: 'Préc.', de: 'Zurück', zh: '上一步', ja: '戻る', pt: 'Voltar', ko: '이전' },
      'Back'
    ),
    next: pick(
      { ar: 'التالي', es: 'Siguiente', fr: 'Suivant', de: 'Weiter', zh: '下一步', ja: '次へ', pt: 'Próximo', ko: '다음' },
      'Next'
    ),
    done: pick(
      { ar: 'إنهاء الجولة', es: 'Finalizar', fr: 'Terminer', de: 'Fertig', zh: '完成引导', ja: '完了', pt: 'Concluir', ko: '완료' },
      'Finish Tour'
    ),
    skip: pick(
      {
        ar: 'تخطي الجولة',
        es: 'Omitir tour',
        fr: 'Ignorer',
        de: 'Überspringen',
        zh: '跳过导览',
        ja: 'スキップ',
        pt: 'Pular Tour',
        ko: '둘러보기 건너뛰기'
      },
      'Skip Tour'
    )
  };
}

function isStepTargetVisible(selector: string): boolean {
  const el = document.querySelector(selector) as HTMLElement | null;
  if (!el || el.offsetParent === null) return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
}

/**
 * Themed onboarding tour powered by `driver.js` (CSS-variable skinned for all 20 themes + RTL Arabic).
 * Keeps the stable automation hooks `#spotlightTourPopover`, `#tourPrevBtn`, `#tourNextBtn` and `#tourSkipBtn`.
 */
export function startSpotlightTour(startIndex = 0): void {
  (document.getElementById('onboardingModal') as HTMLDialogElement | null)?.close();
  stopSpotlightTour();

  const visible = TOUR_STEPS.map((s, i) => ({ s, i })).filter(({ s }) => isStepTargetVisible(s.selector));
  if (visible.length === 0) return;
  const startAt = Math.max(0, visible.findIndex(({ i }) => i >= startIndex));
  const lbls = getTourUiStrings();
  const rtl = document.documentElement.dir === 'rtl';

  const drv = driver({
    showProgress: true,
    progressText: '{{current}}/{{total}}',
    allowClose: true,
    allowKeyboardControl: true,
    smoothScroll: false,
    animate: !document.documentElement.classList.contains('reduced-motion'),
    overlayOpacity: 0.68,
    stagePadding: 6,
    stageRadius: 10,
    popoverClass: `cp-driver-popover${rtl ? ' is-rtl' : ''}`,
    nextBtnText: lbls.next,
    prevBtnText: lbls.back,
    doneBtnText: lbls.done,
    steps: visible.map(({ s }) => ({
      element: s.selector,
      popover: {
        title: escapeHtml(getLoc(s.title)),
        description: escapeHtml(getLoc(s.body)),
        side: 'bottom',
        align: rtl ? 'end' : 'start'
      }
    })),
    onPopoverRender: (popover) => {
      popover.wrapper.id = 'spotlightTourPopover';
      popover.nextButton.id = 'tourNextBtn';
      popover.previousButton.id = 'tourPrevBtn';
      if (!popover.footer.querySelector('#tourSkipBtn')) {
        const skip = document.createElement('button');
        skip.type = 'button';
        skip.id = 'tourSkipBtn';
        skip.textContent = lbls.skip;
        skip.addEventListener('click', (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          stopSpotlightTour();
        });
        popover.footer.insertBefore(skip, popover.footer.firstChild);
      }
    },
    onNextClick: (_el, _step, { driver: d }) => {
      if (d.isLastStep()) {
        playSoundFx('done');
        d.destroy();
        return;
      }
      playSoundFx('tour');
      d.moveNext();
    },
    onPrevClick: (_el, _step, { driver: d }) => {
      playSoundFx('tour');
      d.movePrevious();
    },
    onDestroyed: () => {
      activeDriver = null;
    }
  });

  activeDriver = drv;
  drv.drive(startAt);
}

export function stopSpotlightTour(): void {
  const d = activeDriver;
  activeDriver = null;
  try {
    d?.destroy();
  } catch {
    // Ignore if already destroyed
  }
  document.getElementById('spotlightTourPopover')?.remove();
}
