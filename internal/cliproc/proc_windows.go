//go:build windows

package cliproc

import (
	"os/exec"
	"strconv"
	"syscall"
)

// createNoWindow stops a console window from flashing up for the child,
// since lou is a GUI app.
const createNoWindow = 0x08000000

func Configure(cmd *exec.Cmd) {
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: createNoWindow}
}

// KillTree kills the process and everything it started (agent CLIs
// spawn shells, MCP servers, ...). taskkill /T walks the tree for us.
func KillTree(cmd *exec.Cmd) error {
	if cmd.Process == nil {
		return nil
	}
	k := exec.Command("taskkill", "/T", "/F", "/PID", strconv.Itoa(cmd.Process.Pid))
	Configure(k)
	if err := k.Run(); err != nil {
		return cmd.Process.Kill()
	}
	return nil
}
