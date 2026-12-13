import type { InputHTMLAttributes } from 'react';

export interface NoSavePasswordInputAttrs
  extends Pick<
    InputHTMLAttributes<HTMLInputElement>,
    'type' | 'autoComplete' | 'autoCapitalize' | 'autoCorrect' | 'spellCheck'
  > {
  'data-lpignore': 'true';
  'data-1p-ignore': 'true';
  'data-bwignore': 'true';
  'data-form-type': 'other';
}

/**
 * Prevents browser password managers (Chrome/Edge/Safari/1Password/Bitwarden) from showing
 * Save/Update Password popups on shared POS kiosks, login screens, and Owner PIN prompts.
 * Pair with the `.masked-secret-input` CSS class for visual dot masking without `type="password"`.
 */
export const NO_SAVE_PASSWORD_ATTRS: NoSavePasswordInputAttrs = {
  type: 'text',
  autoComplete: 'off',
  autoCapitalize: 'none',
  autoCorrect: 'off',
  spellCheck: false,
  'data-lpignore': 'true',
  'data-1p-ignore': 'true',
  'data-bwignore': 'true',
  'data-form-type': 'other',
};
