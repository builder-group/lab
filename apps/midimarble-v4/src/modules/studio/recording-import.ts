import type { THostPickedFile } from '@/environment';
import type { TSplitFailure, TSplitProgress, TSplitResult } from '@/modules/music';

/** The import sheet of a recording: the file, Split into Parts as it stands, and the parts that get a marble */
export interface TRecordingImport {
	file: THostPickedFile;
	split: TSplitState;
	// IDs of the parts that each get a marble
	chosen: string[];
}

export type TSplitState =
	| { status: 'idle' }
	| { status: 'running'; jobId: string; startedAt: number; progress: TSplitProgress | null; left: string }
	| { status: 'done'; result: TSplitResult; folder: string }
	| { status: 'failed'; kind: TSplitFailure; details: string };
