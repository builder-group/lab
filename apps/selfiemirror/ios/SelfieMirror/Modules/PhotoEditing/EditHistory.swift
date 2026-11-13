import Foundation

struct EditHistory<Value: Equatable> {
    private var past: [Value] = []
    private var future: [Value] = []
    var canUndo: Bool { !past.isEmpty }
    var canRedo: Bool { !future.isEmpty }

    mutating func record(_ before: Value, _ after: Value) {
        guard before != after else { return }
        past.append(before)
        if past.count > 50 { past.removeFirst() }
        future.removeAll()
    }

    mutating func undo(_ current: Value) -> Value {
        guard let previous = past.popLast() else { return current }
        future.append(current)
        return previous
    }

    mutating func redo(_ current: Value) -> Value {
        guard let next = future.popLast() else { return current }
        past.append(current)
        return next
    }
}
