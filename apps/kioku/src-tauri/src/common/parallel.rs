//! Work on many items spread over a few threads, for steps that read or write hundreds of files, such as the pages
//! a rename rewrites

/// `work` of each item, in the items' order, on up to eight threads once there are enough items to share; a thread
/// that panics answers `failed` for each of its items
pub fn map<T: Sync, R: Send>(
    items: &[T],
    work: impl Fn(&T) -> R + Sync,
    failed: impl Fn(&T) -> R + Sync,
) -> Vec<R> {
    let threads = std::thread::available_parallelism().map_or(1, |n| n.get().min(MOST_THREADS));
    if items.len() < SHARED_FROM || threads < 2 {
        return items.iter().map(&work).collect();
    }
    let (work, failed) = (&work, &failed);
    return std::thread::scope(|scope| {
        let parts: Vec<_> = items
            .chunks(items.len().div_ceil(threads))
            .map(|part| {
                (
                    part,
                    scope.spawn(move || part.iter().map(work).collect::<Vec<_>>()),
                )
            })
            .collect();
        return parts
            .into_iter()
            .flat_map(|(part, thread)| {
                return thread
                    .join()
                    .unwrap_or_else(|_| part.iter().map(failed).collect());
            })
            .collect();
    });
}

const MOST_THREADS: usize = 8;

// Fewer items than this run on the calling thread, where starting threads would cost more than it saves
const SHARED_FROM: usize = 32;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_the_items_order_on_several_threads() {
        let items: Vec<usize> = (0..1000).collect();
        let doubled = map(&items, |n| n * 2, |_| 0);
        assert_eq!(doubled, items.iter().map(|n| n * 2).collect::<Vec<_>>());
    }
}
