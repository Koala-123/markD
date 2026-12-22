import type { CitationToken, ISyntaxRenderOptions } from '../types';
import type Renderer from './index';
import { CLASS_NAMES } from '../../config';

// `[@key]` keeps its source text; it is styled, not replaced, so the document
// round-trips untouched. Formatting it (author, year) needs a library and a
// style, which only the host application has.
export default function citation(
    this: Renderer,
    {
        h,
        cursor,
        block,
        token,
        outerClass,
    }: ISyntaxRenderOptions & { token: CitationToken },
) {
    const className = this.getClassName(outerClass, block, token, cursor);
    const { start, end } = token.range;

    const startMarker = this.highlight(h, block, start, start + 1, token);
    const endMarker = this.highlight(h, block, end - 1, end, token);
    const content = this.highlight(h, block, start + 1, end - 1, token);

    return [
        h(
            `span.${CLASS_NAMES.MU_INLINE_CITATION}.${CLASS_NAMES.MU_INLINE_RULE}`,
            { attrs: { spellcheck: 'false' } },
            [
                h(`span.${className}.${CLASS_NAMES.MU_REMOVE}`, startMarker),
                h('span', content),
                h(`span.${className}.${CLASS_NAMES.MU_REMOVE}`, endMarker),
            ],
        ),
    ];
}
