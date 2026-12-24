const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// "3 of 9 people, 5 opens" when a link counts people, "3 of 9 views" when it counts every open.
export function viewSummary({ countBy, maxViews, viewCount, viewerCount }) {
    const of = (used) => (maxViews ? `${used} of ${maxViews}` : used);
    if (countBy === 'opens') return `${of(viewCount)} ${(maxViews ?? viewCount) === 1 ? 'view' : 'views'}`;
    return `${of(viewerCount)} ${(maxViews ?? viewerCount) === 1 ? 'person' : 'people'}, ${plural(viewCount, 'open', 'opens')}`;
}
