// The feed Mini App has no language packs (they come over MTProto): Web A's components it uses get
// a translation function that returns the key's Russian fallback, or the key itself.
import type { LangFn } from '../../util/localization/types';

const RU: Record<string, string> = {
  Close: 'Закрыть',
  Back: 'Назад',
};

const lang = ((key: string) => RU[key] || key) as unknown as LangFn;
Object.assign(lang, {
  isRtl: false, code: 'ru', languageInfo: { pluralCode: 'ru' }, rawCode: 'ru', with: () => '',
  region: () => '',
  conjunction: (list: string[]) => list.join(', '),
  disjunction: (list: string[]) => list.join(' или '),
  number: (n: number) => String(n), internalFormatters: {},
});

// eslint-disable-next-line @eslint-react/no-unnecessary-use-prefix -- stub keeps the Web A hook name (Vite alias)
export default function useLang(): LangFn {
  return lang;
}
