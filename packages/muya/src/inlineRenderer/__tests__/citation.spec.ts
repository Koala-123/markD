import { describe, expect, it } from 'vitest';
import { tokenizer, tokensToPlainText } from '../lexer';

const kinds = (src: string) => tokenizer(src).map(token => token.type);

describe('citation inline token', () => {
    it('reads a Pandoc citation as one token with its raw text', () => {
        const tokens = tokenizer('As shown [@smith2020, p. 3] here.');
        expect(tokens.map(token => token.type)).toEqual(['text', 'citation', 'text']);
        expect(tokens[1]).toMatchObject({ raw: '[@smith2020, p. 3]', content: '@smith2020, p. 3', range: { start: 9, end: 27 } });
    });

    it('accepts prefixes, several keys and a suppressed author', () => {
        expect(kinds('[see @a; -@b, ch. 2]')).toEqual(['citation']);
        expect(kinds('[-@b]')).toEqual(['citation']);
    });

    it('leaves links, references, definitions and e-mail alone', () => {
        expect(kinds('[@a](https://x.test)')).not.toContain('citation');
        expect(kinds('[@a][ref]')).not.toContain('citation');
        expect(kinds('[@a]: https://x.test')).not.toContain('citation');
        expect(kinds('[mail me@example.com]')).not.toContain('citation');
        expect(kinds('\\[@a]')).not.toContain('citation');
    });

    it('is not taken from inside inline code', () => {
        expect(kinds('`[@a]`')).toEqual(['inline_code']);
    });

    it('counts as its own text for a heading slug', () => {
        expect(tokensToPlainText(tokenizer('Intro [@a]'))).toBe('Intro @a');
    });
});
