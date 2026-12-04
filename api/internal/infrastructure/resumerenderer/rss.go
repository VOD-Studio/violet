package resumerenderer

import (
	"bufio"
	"bytes"
	"fmt"
	"os"
	"strconv"
	"strings"

	"github.com/shirou/gopsutil/v3/process"
)

// ProcessTreeRssMB 统计当前 Go 渲染器进程与 Chromium 整棵进程树（主进程 + renderer/gpu/utility 子进程）
// 的真实物理常驻内存总和（MB）。
//
// 在 Linux 下优先读取 `/proc/<pid>/smaps_rollup` 的 `Pss`（Proportional Set Size），
// 避免 Chromium 多子进程映射同一份只读二进制/字体库时按 VmRSS 重复计算 5–8 倍导致误重启；
// 非 Linux 或无法读取 `smaps_rollup` 时自动回退到 gopsutil 的单进程 RSS。
func ProcessTreeRssMB(browserPID int) int {
	visited := make(map[int32]struct{}, 16)
	var totalBytes uint64

	addProcess := func(pid int32) {
		if pid <= 0 {
			return
		}
		if _, seen := visited[pid]; seen {
			return
		}
		visited[pid] = struct{}{}
		totalBytes += processPhysicalBytes(pid)
	}

	addTree := func(rootPID int32) {
		if rootPID <= 0 {
			return
		}
		queue := []int32{rootPID}
		for len(queue) > 0 {
			pid := queue[0]
			queue = queue[1:]
			if _, seen := visited[pid]; seen {
				continue
			}
			visited[pid] = struct{}{}

			totalBytes += processPhysicalBytes(pid)

			p, err := process.NewProcess(pid)
			if err != nil {
				continue
			}
			children, err := p.Children()
			if err != nil {
				continue
			}
			for _, child := range children {
				if child != nil {
					queue = append(queue, child.Pid)
				}
			}
		}
	}

	addProcess(int32(os.Getpid()))
	if browserPID > 0 {
		addTree(int32(browserPID))
	}

	return int(totalBytes / (1024 * 1024))
}

func processPhysicalBytes(pid int32) uint64 {
	if pss, ok := readLinuxPSSBytes(pid); ok {
		return pss
	}
	p, err := process.NewProcess(pid)
	if err != nil {
		return 0
	}
	if mi, err := p.MemoryInfo(); err == nil && mi != nil {
		return mi.RSS
	}
	return 0
}

func readLinuxPSSBytes(pid int32) (uint64, bool) {
	data, err := os.ReadFile(fmt.Sprintf("/proc/%d/smaps_rollup", pid))
	if err != nil {
		return 0, false
	}
	return parseSmapsRollupPSSBytes(data)
}

func parseSmapsRollupPSSBytes(data []byte) (uint64, bool) {
	sc := bufio.NewScanner(bytes.NewReader(data))
	for sc.Scan() {
		line := sc.Text()
		if !strings.HasPrefix(line, "Pss:") {
			continue
		}
		fields := strings.Fields(line)
		if len(fields) < 2 {
			return 0, false
		}
		kb, err := strconv.ParseUint(fields[1], 10, 64)
		if err != nil {
			return 0, false
		}
		return kb * 1024, true
	}
	return 0, false
}
