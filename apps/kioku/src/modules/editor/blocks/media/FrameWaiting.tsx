import React from 'react';
import type { TIcon } from '@/components';
import type { TBlockPartProps } from '../../spec';

/**
 * A frame of another site that waits or can't show, in the frame's place: a mark on a tile beside its name and a
 * second line, where it comes from or why it waits, then what to do. Over a video's poster it is a frosted card. An
 * embed that waits for a click or the network shows it, and an embed or a PDF whose site refuses to be framed.
 */
export const FrameWaiting: React.FC<TFrameWaitingProps> = (props) => {
	const { mark: Mark, name, why, poster = '', children } = props;
	return (
		<div className="kioku-frame-waiting" data-poster={poster !== '' ? '' : undefined}>
			{poster !== '' ? <img src={poster} alt="" draggable={false} /> : null}
			<div className="kioku-frame-waiting-body">
				<div className="kioku-frame-waiting-head">
					<span className="kioku-frame-waiting-mark" aria-hidden>
						<Mark />
					</span>
					<div className="kioku-frame-waiting-text">
						<span className="kioku-frame-waiting-name">{name}</span>
						<p className="kioku-frame-waiting-why">{why}</p>
					</div>
				</div>
				{children != null ? <div className="kioku-frame-waiting-actions">{children}</div> : null}
			</div>
		</div>
	);
};

interface TFrameWaitingProps {
	/** The site's mark, or one for the frame's kind */
	mark: TIcon;
	name: string;
	/** Where it comes from, or why it waits */
	why: React.ReactNode;
	/** A video's poster as the window loads it, shown behind */
	poster?: string;
	/** What to do, buttons with their icons */
	children?: React.ReactNode;
}

/**
 * Whether the site at `url` refuses to be shown in a frame, by the host's `frames.refuses`: `undefined` while that is
 * asked, so the frame isn't drawn blank first, and `false` without a `url` or a way to ask
 */
export function useFrameRefusal(
	host: TBlockPartProps['host'],
	url: string | null
): boolean | undefined {
	const refuses = host.web?.frames.refuses;
	const [answer, setAnswer] = React.useState<{ url: string; refuses: boolean } | null>(null);
	React.useEffect(() => {
		if (url == null || refuses == null) {
			return;
		}
		let isLive = true;
		void refuses(url).then((refused) => {
			if (isLive) {
				setAnswer({ url, refuses: refused });
			}
		});
		return () => {
			isLive = false;
		};
	}, [url, refuses]);
	if (url == null || refuses == null) {
		return false;
	}
	return answer?.url === url ? answer.refuses : undefined;
}
