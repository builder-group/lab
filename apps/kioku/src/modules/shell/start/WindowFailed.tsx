import React from 'react';
import { Button, cardVariants } from '@/components';
import { cn } from '@/lib';

/**
 * The window after a part of it failed outside any block, which a block's own boundary would have kept to its place:
 * what went wrong and a way back, so the window is never blank. Reload opens the workspace again, as at launch.
 */
export const WindowFailed: React.FC<{ message: string }> = (props) => {
	const { message } = props;
	return (
		<div className="flex h-full p-2">
			<div
				data-tauri-drag-region
				className={cn(
					cardVariants({ variant: 'panel' }),
					'min-w-0 flex-1 items-center justify-center p-8'
				)}
			>
				<div role="alert" className="flex max-w-sm flex-col items-start gap-0.5">
					<p className="text-base-content text-sm font-medium">Kioku ran into a problem</p>
					<p className="text-muted text-sm">{message}</p>
					<div className="mt-3 flex gap-1">
						<Button
							variant="default"
							intent="primary"
							size="xl"
							onClick={() => window.location.reload()}
						>
							Reload
						</Button>
					</div>
				</div>
			</div>
		</div>
	);
};
