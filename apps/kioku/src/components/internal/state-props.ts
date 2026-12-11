/**
 * A part's props with the `disabled` of Base UI or the DOM as the library's `isDisabled`: every boolean a part takes is
 * `isX`, and the part passes it on to what it renders, which draws it as `data-disabled` or `:disabled`
 */
export type TWithIsDisabled<GProps> = Omit<GProps, 'disabled'> & {
	/** Whether it can't be used now */
	isDisabled?: boolean;
};
