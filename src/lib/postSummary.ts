const mobileSummaryLimit = 30;
const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('zh', { granularity: 'grapheme' }) : null;

export function mobilePostSummary(summary: string): string {
    const characters = segmenter ? Array.from(segmenter.segment(summary), item => item.segment) : Array.from(summary);
    if (characters.length <= mobileSummaryLimit) return summary;
    return characters.slice(0, mobileSummaryLimit).join('').trimEnd() + '…';
}
