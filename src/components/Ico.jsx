/* eslint-disable react-refresh/only-export-components */
// Line icons instead of emoji (Aditya, 5 Dec 2026: "not more emoji typed
// look"). Old labels and data still carry an emoji as a short code; Ico and
// ic() turn each one into a matching lucide line icon that takes the text
// colour, so the whole app reads as one calm, professional set.
//   <Ico e="📞" />           one icon from an emoji
//   <Ico n="Phone" />        one icon by lucide name
//   {ic('📞 Call parent')}   a label whose emoji become icons
//   noEmoji('✅ Saved')      plain text for titles, placeholders, toasts
import React from 'react';
import {
    Phone, GraduationCap, AlarmClock, ReceiptText, CircleCheck, House, School, NotebookPen, Mic, Search, Wallet,
    Check, X, CalendarDays, MessageCircle, Handshake, Flame, Inbox, Trophy, Calculator, Calendar, Undo2, Pencil, MapPin,
    Headphones, Trash2, Hourglass, Sprout, Leaf, CreditCard, ClipboardList, BookOpen, Presentation, Timer, Bell, Users,
    ConciergeBell, Landmark, Paperclip, BriefcaseBusiness, Link, Star, Ban, Smartphone, Ticket, Compass, Hand, RefreshCw,
    Armchair, Medal, MailOpen, PenLine, Coffee, Zap, Lock, Snowflake, User, IdCard, Tag, Laptop, Banknote, CalendarRange,
    Sun, Sparkles, PhoneCall, Footprints, Megaphone, Pin, PhoneOff, CloudSun, TrendingDown, Wrench, Rocket, LockKeyhole,
    Folder, Download, BedDouble, ChartColumn, Save, ArrowRight, Clock3, Cake, TrendingUp, Mail, MessagesSquare, Notebook, CircleX,
    Repeat, FileText, FolderOpen, Printer, Settings, Smile, HeartCrack, Target, Scale, Moon, Plus, Building2, Sofa, Send,
    TriangleAlert, UserRound, Award, Clock9, Baby, BicepsFlexed, Package, Backpack, Shirt, Camera,
} from 'lucide-react';

// [icon, optional fixed colour]. Colour is kept only where it carries meaning
// (hot / warm / cold, warnings, stars, done); everything else uses currentColor.
const MAP = {
    '⚠': [TriangleAlert, 'var(--warn, #C0841A)'], '📞': [Phone], '✓': [Check], '🎓': [GraduationCap], '⏰': [AlarmClock],
    '🧾': [ReceiptText], '✅': [CircleCheck, 'var(--ok)'], '🏠': [House], '🏫': [School],
    '📝': [NotebookPen], '🎙': [Mic], '🔎': [Search], '🔍': [Search], '💰': [Wallet], '✕': [X], '❌': [CircleX, 'var(--late)'],
    '🗓': [CalendarDays], '📅': [Calendar], '📆': [CalendarRange], '💬': [MessageCircle], '🤝': [Handshake],
    '🔥': [Flame, '#E0663A'], '📥': [Inbox], '🏆': [Trophy], '🧮': [Calculator], '↩': [Undo2], '✏': [Pencil], '✍': [PenLine],
    '📍': [MapPin], '🎧': [Headphones], '🗑': [Trash2], '⏳': [Hourglass], '🌱': [Sprout], '🌿': [Leaf], '💳': [CreditCard],
    '📋': [ClipboardList], '📚': [BookOpen], '🧑‍🏫': [Presentation], '👩‍🏫': [Presentation], '⏱': [Timer], '🔔': [Bell],
    '👥': [Users], '🛎': [ConciergeBell], '👨‍👩‍👧': [Users], '👪': [Users], '🏦': [Landmark], '🏛': [Landmark],
    '📎': [Paperclip], '🧑‍💼': [BriefcaseBusiness], '🔗': [Link], '★': [Star, '#E0A526', true], '⭐': [Star, '#E0A526', true], '☆': [Star, 'var(--edge, #DAD2C3)'],
    '⛔': [Ban, 'var(--late)'], '🚫': [Ban, 'var(--late)'], '📱': [Smartphone], '🎫': [Ticket], '🧭': [Compass],
    '🔄': [RefreshCw], '🔁': [Repeat], '🪑': [Armchair], '💺': [Armchair], '🛋': [Sofa], '🏅': [Medal], '🥇': [Medal, '#D4A017'],
    '🥈': [Medal, '#9AA3AB'], '🥉': [Medal, '#B8794A'], '📭': [MailOpen], '🧑‍🎓': [GraduationCap], '👩‍🎓': [GraduationCap],
    '☕': [Coffee], '⚡': [Zap], '🔒': [Lock], '🔐': [LockKeyhole], '🧊': [Snowflake, '#5B8DB8'], '👤': [User],
    '👨': [UserRound], '👩': [UserRound], '👧': [UserRound], '👦': [UserRound], '🙋': [Hand], '🪪': [IdCard], '🏷': [Tag], '📦': [Package], '🎒': [Backpack], '👕': [Shirt], '📸': [Camera], '📷': [Camera],
    '💻': [Laptop], '💵': [Banknote], '💸': [Banknote], '☀': [Sun], '🌙': [Moon], '✨': [Sparkles], '☎': [PhoneCall],
    '🚶': [Footprints], '🎤': [Mic], '🗣': [Megaphone], '📣': [Megaphone], '📌': [Pin], '📵': [PhoneOff], '📴': [PhoneOff],
    '🌤': [CloudSun, '#D39A1E'], '📉': [TrendingDown], '📈': [TrendingUp], '🛠': [Wrench], '⚙': [Settings], '🚀': [Rocket],
    '⬇': [Download], '📁': [Folder], '📂': [FolderOpen], '🗂': [FolderOpen], '🏨': [BedDouble], '📊': [ChartColumn], '💾': [Save],
    '➡': [ArrowRight], '🕑': [Clock3], '🕘': [Clock9], '🎂': [Cake], '✉': [Mail], '📨': [Send], '📒': [Notebook],
    '📄': [FileText], '🖨': [Printer], '🙂': [Smile], '💔': [HeartCrack], '🎯': [Target], '⚖': [Scale], '➕': [Plus],
    '🏢': [Building2], '🏅️': [Award], '👶': [Baby], '💪': [BicepsFlexed],
};

// One emoji (with optional variation selector and ZWJ joins).
export const EMOJI_RE = /(?:[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B50}\u{23F0}-\u{23FA}\u{231A}\u{231B}\u{21A9}](?:️)?(?:‍[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}](?:️)?)*)/gu;
const key = (e) => String(e || '').replace(/️/g, '');
const ICONS = { Phone, Check, X, Star, Search, Users, Calendar, Bell, Wallet, House, Mic, Pencil, Trash2, Plus, Sun, Moon, Flame, Snowflake, CloudSun, TriangleAlert, CircleCheck, MessageCircle, GraduationCap, ReceiptText, Hotel: BedDouble };

export const hasIcon = (e) => !!MAP[key(e)];

export const Ico = ({ e, n, size, className = '', color, strokeWidth = 2, style, ...rest }) => {
    const hit = n ? [ICONS[n]] : MAP[key(e)];
    if (!hit || !hit[0]) return null;
    const [C, tone, filled] = hit;
    const dim = size || '1.08em';
    return <C aria-hidden="true" focusable="false" strokeWidth={strokeWidth} className={`kap-ico ${className}`} fill={filled ? 'currentColor' : 'none'}
        style={{ display: 'inline-block', verticalAlign: '-0.17em', flexShrink: 0, width: dim, height: dim, color: color || tone, ...style }} {...rest} />;
};

// Turn the emoji inside a label into icons. Anything that is not a string
// (numbers, elements, null) is returned unchanged, so ic() can wrap any child.
export const ic = (v, props) => {
    if (typeof v !== 'string') return v;
    if (!v.match(EMOJI_RE)) return v;
    const out = [];
    let last = 0, k = 0;
    v.replace(EMOJI_RE, (m, at) => {
        if (!MAP[key(m)]) return m; // unknown emoji (e.g. typed by staff in a note) stays as text
        if (at > last) out.push(v.slice(last, at));
        out.push(<Ico key={k++} e={m} {...props} />);
        last = at + m.length;
        return m;
    });
    if (last < v.length) out.push(v.slice(last));
    return out;
};

// Plain text with the emoji taken out (titles, placeholders, aria labels).
export const noEmoji = (v) => (typeof v === 'string' ? v.replace(EMOJI_RE, '').replace(/\s{2,}/g, ' ').trim() : v);

export default Ico;

// Soft colour per menu icon (Aditya, 6 Dec 2026: the plain grey side panel
// looked dull, so every menu icon sits on its own pastel tile).
const TONE_OF = {
    '🏠': 'sage', '🛎': 'butter', '💬': 'blue', '🎓': 'lilac', '🎧': 'teal', '☎': 'teal', '🏆': 'butter', '🗓': 'coral',
    '📣': 'pink', '📝': 'sage', '📁': 'blue', '🧮': 'lilac', '🧾': 'sage', '📞': 'coral', '📵': 'pink', '⏰': 'butter', '↩': 'pink',
    '💳': 'blue', '🏛': 'teal', '👩‍🎓': 'lilac', '🧑‍🎓': 'lilac', '📚': 'coral', '📅': 'coral', '👥': 'blue', '📊': 'teal',
};
export const toneOf = (e) => TONE_OF[key(e)] || 'sage';
