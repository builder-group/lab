import Foundation

struct FittedCircle: Sendable {
    var x: Double
    var y: Double
    var radius: Double
    var support: Double = 0  // Fraction of sampled boundary points near the circle
    var coverage: Double = 0  // Fraction of occupied angular bins around the circle
    var maskOverlap: Double = 0  // Intersection over union with the filled silhouette

    var isReliable: Bool {
        // Incomplete arcs need stronger silhouette agreement to avoid snapping to background curves
        support >= 0.3 && coverage >= 0.75 && maskOverlap >= 0.55 && (coverage >= 0.875 || maskOverlap >= 0.8)
    }
}

enum MaskCircleFitter {
    private struct Point {
        var x: Double
        var y: Double
    }

    static func fit(mask: [UInt8], width: Int, height: Int, box: MirrorBox, guide: FittedCircle? = nil) -> FittedCircle?
    {
        guard width > 2, height > 2, width <= Int.max / height, mask.count >= width * height,
            [box.x1, box.y1, box.x2, box.y2].allSatisfy(\.isFinite), box.x2 > box.x1, box.y2 > box.y1
        else { return nil }
        if let guide {
            guard [guide.x, guide.y, guide.radius].allSatisfy(\.isFinite), guide.radius > 0 else { return nil }
        }
        // Reflections can be holes in SAM's mask. Only the outer silhouette describes the mirror rim
        let mask = fillingHoles(mask, width: width, height: height)
        var points: [Point] = []
        for y in 1..<(height - 1) {
            for x in 1..<(width - 1) {
                let i = y * width + x
                if mask[i] != 0
                    && (mask[i - 1] == 0 || mask[i + 1] == 0 || mask[i - width] == 0 || mask[i + width] == 0)
                {
                    points.append(Point(x: Double(x), y: Double(y)))
                }
            }
        }
        guard points.count >= 12 else { return nil }
        let stride = max(1, points.count / 600)
        let sampled = points.enumerated().compactMap { $0.offset % stride == 0 ? $0.element : nil }
        var seed: UInt32 = 4781
        func randomIndex() -> Int {
            seed = 1_664_525 &* seed &+ 1_013_904_223
            return Int(floor(Double(seed) / 4_294_967_296 * Double(sampled.count)))
        }
        let span = max(box.x2 - box.x1, box.y2 - box.y1)
        func valid(_ circle: FittedCircle) -> Bool {
            guard
                circle.radius.isFinite && circle.radius > span * 0.28 && circle.radius < span * 0.72
                    && circle.x > box.x1 && circle.x < box.x2 && circle.y > box.y1 && circle.y < box.y2
            else { return false }
            guard let guide else { return true }
            return hypot(circle.x - guide.x, circle.y - guide.y) <= guide.radius * 0.65
                && circle.radius >= guide.radius * 0.6 && circle.radius <= guide.radius * 1.45
        }
        var best: (circle: FittedCircle, score: Double, points: [Point])?
        func evaluate(_ candidate: FittedCircle) -> (circle: FittedCircle, score: Double, points: [Point]) {
            var circle = candidate
            let tolerance = max(1.1, circle.radius * 0.055)
            let inliers = sampled.filter { abs(hypot($0.x - circle.x, $0.y - circle.y) - circle.radius) < tolerance }
            let bins = Set(
                inliers.map {
                    min(23, Int(floor((atan2($0.y - circle.y, $0.x - circle.x) + .pi) * 24 / (2 * .pi))))
                })
            circle.coverage = Double(bins.count) / 24
            circle.support = Double(inliers.count) / Double(sampled.count)
            let displacement = guide.map { hypot(circle.x - $0.x, circle.y - $0.y) / $0.radius } ?? 0
            let sizeChange = guide.map { abs(circle.radius / $0.radius - 1) } ?? 0
            let score = circle.support * circle.coverage / (1 + displacement * 0.2 + sizeChange * 0.15)
            return (circle, score, inliers)
        }
        if let guide, valid(guide) { best = evaluate(guide) }
        for _ in 0..<400 {
            guard let circle = through(sampled[randomIndex()], sampled[randomIndex()], sampled[randomIndex()]),
                valid(circle)
            else { continue }
            let candidate = evaluate(circle)
            if best == nil || candidate.score > best!.score { best = candidate }
        }
        guard var best else { return nil }
        for _ in 0..<3 {
            guard let refined = leastSquares(best.points), valid(refined) else { break }
            let candidate = evaluate(refined)
            guard candidate.score >= best.score else { break }
            best = candidate
        }
        var circle = best.circle
        var intersection = 0
        var union = 0
        let radiusSquared = circle.radius * circle.radius
        for y in 0..<height {
            let dy = Double(y) - circle.y
            let dySquared = dy * dy
            for x in 0..<width {
                let dx = Double(x) - circle.x
                let inside = dx * dx + dySquared <= radiusSquared
                let foreground = mask[y * width + x] != 0
                if inside && foreground { intersection += 1 }
                if inside || foreground { union += 1 }
            }
        }
        circle.maskOverlap = Double(intersection) / Double(max(1, union))
        return circle
    }

    private static func fillingHoles(_ mask: [UInt8], width: Int, height: Int) -> [UInt8] {
        // Flood exterior background to zero; enclosed background stays filled
        var filled = [UInt8](repeating: 1, count: width * height)
        var queue: [Int] = []
        queue.reserveCapacity(width * height)
        func append(_ index: Int) {
            if mask[index] == 0 && filled[index] != 0 {
                filled[index] = 0
                queue.append(index)
            }
        }
        for x in 0..<width {
            append(x)
            append((height - 1) * width + x)
        }
        for y in 0..<height {
            append(y * width)
            append(y * width + width - 1)
        }
        var next = 0
        while next < queue.count {
            let index = queue[next]
            next += 1
            let x = index % width
            if x > 0 { append(index - 1) }
            if x + 1 < width { append(index + 1) }
            if index >= width { append(index - width) }
            if index + width < width * height { append(index + width) }
        }
        return filled
    }

    private static func through(_ a: Point, _ b: Point, _ c: Point) -> FittedCircle? {
        let d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y))
        guard abs(d) >= 1e-7 else { return nil }
        let aa = a.x * a.x + a.y * a.y
        let bb = b.x * b.x + b.y * b.y
        let cc = c.x * c.x + c.y * c.y
        let x = (aa * (b.y - c.y) + bb * (c.y - a.y) + cc * (a.y - b.y)) / d
        let y = (aa * (c.x - b.x) + bb * (a.x - c.x) + cc * (b.x - a.x)) / d
        return FittedCircle(x: x, y: y, radius: hypot(x - a.x, y - a.y))
    }

    private static func leastSquares(_ points: [Point]) -> FittedCircle? {
        var matrix = Array(repeating: Array(repeating: 0.0, count: 4), count: 3)
        for p in points {
            let row = [p.x, p.y, 1]
            let value = -(p.x * p.x + p.y * p.y)
            for i in 0..<3 {
                for j in 0..<3 { matrix[i][j] += row[i] * row[j] }
                matrix[i][3] += row[i] * value
            }
        }
        for col in 0..<3 {
            var pivot = col
            for i in col..<3 where abs(matrix[i][col]) > abs(matrix[pivot][col]) { pivot = i }
            matrix.swapAt(col, pivot)
            guard abs(matrix[col][col]) >= 1e-8 else { return nil }
            let scale = matrix[col][col]
            for j in col..<4 { matrix[col][j] /= scale }
            for i in 0..<3 where i != col {
                let factor = matrix[i][col]
                for j in col..<4 { matrix[i][j] -= factor * matrix[col][j] }
            }
        }
        let a = matrix[0][3]
        let b = matrix[1][3]
        let c = matrix[2][3]
        let r2 = (a * a + b * b) / 4 - c
        return r2 > 0 ? FittedCircle(x: -a / 2, y: -b / 2, radius: sqrt(r2)) : nil
    }
}
