import { spacing } from './theme';

// The pantry Add button's geometry; the list's bottom padding derives from it so the last row clears the button.
export const FAB_SIZE = 56;
export const FAB_OFFSET = spacing.xl;
export const FAB_CLEARANCE_MARGIN = spacing.lg;
export const LIST_BOTTOM_CLEARANCE = FAB_SIZE + FAB_OFFSET + FAB_CLEARANCE_MARGIN;
