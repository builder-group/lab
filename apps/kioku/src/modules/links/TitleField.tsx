import React from 'react';
import { errorMessage } from '@/lib';
import type { TLineEdit, TLineEditorHandle } from '../editor';
import { titleInput, useWorkspace } from '../workspace';
import { LineField, type TLineFieldProps } from './LineField';

/**
 * The title of a page or database, typed at the top of what it names: it holds text, date mentions and page links
 * (`LineField`), shows in the tab, the sidebar and lists as it is typed, and renames the page or database once it is
 * left. A refused rename keeps the old title and says why under it until the title is edited again.
 */
export const TitleField: React.FC<TTitleFieldProps> = (props) => {
	const { path, handleRef, ...line } = props;
	const workspace = useWorkspace();
	const [refusal, setRefusal] = React.useState<string | null>(null);
	const refusalId = React.useId();
	// The title typed since it was read, which leaving it renames to
	const editRef = React.useRef<TLineEdit | null>(null);

	const commit = (): void => {
		const edit = editRef.current;
		editRef.current = null;
		if (edit == null || !edit.isChanged) {
			return;
		}
		workspace.pages.rename(path, titleInput(edit)).then(
			(renamed) => {
				// Its file's title from here on, unless it is typed on already. One that moved shows the title at its old path
				// until lists name the new one.
				if (renamed === path && editRef.current == null) {
					workspace.showTitle(path, null);
				}
			},
			(error: unknown) => {
				workspace.showTitle(path, null);
				handleRef.current?.reset();
				setRefusal(errorMessage(error));
			}
		);
	};

	return (
		<>
			<LineField
				{...line}
				path={path}
				ariaInvalid={refusal != null}
				ariaDescribedBy={refusal != null ? refusalId : undefined}
				handleRef={handleRef}
				onChange={(edit) => {
					editRef.current = edit;
					setRefusal(null);
					// The tab, the sidebar and a database's rows show the title as it is typed, before the rename writes it
					workspace.showTitle(path, edit.isChanged ? edit : null);
				}}
				onLeave={commit}
			/>
			{refusal != null ? (
				<p id={refusalId} role="alert" className="text-error-ink mt-1 text-sm font-normal">
					{refusal}
				</p>
			) : null}
		</>
	);
};

interface TTitleFieldProps extends Pick<
	TLineFieldProps,
	'line' | 'path' | 'readOnly' | 'placeholder' | 'label' | 'className' | 'onEnter' | 'onDown'
> {
	handleRef: React.RefObject<TLineEditorHandle | null>;
}
