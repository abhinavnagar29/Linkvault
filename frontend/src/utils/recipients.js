let nextKey = 0;
export const emptyRecipient = () => ({ key: (nextKey += 1), email: '', maxViews: '', until: '' });
