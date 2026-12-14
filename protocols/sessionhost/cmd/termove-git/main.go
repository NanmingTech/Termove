package main

import (
	"context"
	"fmt"
	"io"
	"os"

	"github.com/NanmingTech/Termove/protocols/sessionhost/filework"
	"github.com/NanmingTech/Termove/protocols/sessionhost/gitwork"
)

func main() {
	isFiles := len(os.Args) > 1 && os.Args[1] == "--files"
	limit := int64((1 << 20) + 1)
	if isFiles {
		limit = (8 << 20) + 1
	}
	body, e := io.ReadAll(io.LimitReader(os.Stdin, limit))
	if e != nil {
		os.Exit(1)
	}
	if isFiles {
		fmt.Fprint(os.Stdout, filework.JSON(context.Background(), string(body)))
		return
	}
	fmt.Fprint(os.Stdout, gitwork.JSON(context.Background(), string(body)))
}
