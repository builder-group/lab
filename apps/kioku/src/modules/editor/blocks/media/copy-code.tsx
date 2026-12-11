import React from 'react';
import { CheckIcon, CopyIcon, copyText, ToolbarButton } from '@/components';

/** Copies a block's code, and says for a moment after that it did */
export function useCopyCode(getText: () => string): TCopyCode {
	const [isCopied, setIsCopied] = React.useState(false);
	React.useEffect(() => {
		if (!isCopied) {
			return;
		}
		const timer = window.setTimeout(() => setIsCopied(false), COPIED_MS);
		return () => window.clearTimeout(timer);
	}, [isCopied]);
	return { isCopied, copy: () => void copyText(getText()).then(setIsCopied) };
}

/** A block toolbar's Copy code, Notion's, which shows a check once it copied */
export const CopyCodeButton: React.FC<TCopyCode> = (props) => {
	const { isCopied, copy } = props;
	return (
		<ToolbarButton label={isCopied ? 'Copied' : 'Copy code'} onClick={copy}>
			{isCopied ? <CheckIcon /> : <CopyIcon />}
		</ToolbarButton>
	);
};

interface TCopyCode {
	isCopied: boolean;
	copy: () => void;
}

const COPIED_MS = 2000;
