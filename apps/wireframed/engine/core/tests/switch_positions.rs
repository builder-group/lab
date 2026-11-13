use std::collections::{BTreeSet, HashSet};

use wireframed_core::sizing::walk::{ExclusiveWires, over_switch_positions};

#[test]
fn switch_positions_share_the_budget_and_rule_out_other_throws() {
	let throws = |sets: &[&[usize]]| sets.iter().map(|set| set.iter().copied().collect::<BTreeSet<usize>>()).collect::<Vec<_>>();
	let mut asked: Vec<Vec<usize>> = Vec::new();
	let mut explore = |blocked: &HashSet<usize>| {
		let mut sorted: Vec<usize> = blocked.iter().copied().collect();
		sorted.sort_unstable();
		asked.push(sorted.clone());
		// Every position leads to a switch of the same three throws, until the budget says stop. Wire 1 is on all of them.
		(1, vec![ExclusiveWires { node: 0, throws: throws(&[&[1, 10], &[1, 20], &[1, 30]]) }])
	};
	let combine = |answers: Vec<i32>| answers.iter().sum::<i32>();
	let answer = over_switch_positions(&HashSet::from([5]), 4, &mut explore, &combine);
	// 4 / 3 is 1 for each throw, and 1 / 3 is 0 for each of those, which stand as they are.
	assert_eq!(answer, 9);
	assert_eq!(asked.len(), 1 + 3 + 9);
	assert_eq!(asked[0], [5]);
	assert_eq!(asked[1], [5, 20, 30]);
	assert_eq!(asked[2], [5, 20, 30]);
	assert_eq!(asked[3], [5, 10, 20, 30]);
	assert!(asked.iter().all(|blocked| !blocked.contains(&1)));
}
